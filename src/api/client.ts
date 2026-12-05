import type {
  ChatStreamPayload,
  CommentStreamPayload,
  ForwardPostPayload,
  ForwardPostResponse,
  IAboutResponse,
  IChatConversation,
  IChatConversationResponse,
  IChatConversationsResponse,
  IChatMessage,
  IChatMessagesResponse,
  IChatParticipant,
  IChatReadResponse,
  IChatUserDirectory,
  IChatUsersResponse,
  ICommentDeleteResponse,
  ICommentItem,
  ICommentLikeResponse,
  ICommentListResponse,
  ICommentMutationResponse,
  ICreateAccountPayload,
  ICreateCommentPayload,
  ICreatePostPayload,
  ICreatePostResponse,
  IHealthResponse,
  ILoginPayload,
  ILoginResponse,
  ILogoutResponse,
  INotificationItem,
  INotificationListResponse,
  INotificationReadResponse,
  INotificationsReadAllResponse,
  IPostAuthorProfile,
  IPostItem,
  IPostList,
  IRegisterResponse,
  ISendChatMessagePayload,
  ISendChatMessageResponse,
  ISharedPostPreview,
  IUserProfile,
  NotificationStreamPayload,
  RawPostItem,
} from '../types/models';

export const API_ENDPOINTS = {
  HEALTH: '/health',
  ABOUT: '/api/about',
  POSTS: '/api/posts',
  CATEGORIES: '/api/categories',
  COMMENTS: '/api/comments',
  NOTIFICATIONS: '/api/notifications',
  CHAT: '/api/chat',
  CREATE_USER: '/api/users',
  LOGIN: '/api/users/login',
  PROFILE: '/api/users/profile',
  UPLOAD_IMAGE: '/api/upload/images',
  AUTH_LOGOUT: '/auth/logout',
  AUTH_AUTHENTIK: '/auth/authentik',
} as const;

export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

let customBaseUrl: string | null = null;
let currentAuthToken: string | null = null;

function readEnvApiUrl(): string | undefined {
  try {
    const publicApiUrl = import.meta.env?.PUBLIC_API_URL;
    if (typeof publicApiUrl === 'string' && publicApiUrl.trim().length > 0) {
      return publicApiUrl.trim();
    }
  } catch {
    // ignore in non-bundler environments
  }
  try {
    if (typeof process !== 'undefined' && process.env?.PUBLIC_API_URL) {
      return process.env.PUBLIC_API_URL.trim();
    }
  } catch {
    // ignore in Lynx runtime without process
  }
  return undefined;
}

function readGlobalPropsApiUrl(): string | undefined {
  try {
    const g = globalThis as unknown as {
      lynx?: { __globalProps?: { apiBaseUrl?: string } };
    };
    const propUrl = g.lynx?.__globalProps?.apiBaseUrl;
    if (typeof propUrl === 'string' && propUrl.trim().length > 0) {
      return propUrl.trim();
    }
  } catch {
    // ignore
  }
  return undefined;
}

function detectPlatform(): string {
  try {
    const g = globalThis as unknown as {
      SystemInfo?: { platform?: string };
      lynx?: { __globalProps?: { platform?: string } };
    };
    const p = g.SystemInfo?.platform ?? g.lynx?.__globalProps?.platform ?? '';
    return String(p).toLowerCase();
  } catch {
    return '';
  }
}

function isWebHttpRuntime(): boolean {
  try {
    if (
      typeof window !== 'undefined' &&
      typeof window.location?.origin === 'string' &&
      window.location.origin.startsWith('http')
    ) {
      return true;
    }
    const gLoc = (globalThis as unknown as { location?: { origin?: string } }).location;
    if (typeof gLoc?.origin === 'string' && gLoc.origin.startsWith('http')) {
      return true;
    }
    return detectPlatform() === 'web';
  } catch {
    return false;
  }
}

export function setApiBaseUrl(url: string | null): void {
  customBaseUrl = url === null ? null : url.replace(/\/+$/, '');
}

export function getApiBaseUrl(): string {
  if (customBaseUrl !== null) {
    return customBaseUrl;
  }
  const envUrl = readEnvApiUrl() ?? readGlobalPropsApiUrl();
  if (envUrl) {
    return envUrl.replace(/\/+$/, '');
  }
  if (isWebHttpRuntime()) {
    return '';
  }
  if (detectPlatform() === 'android') {
    return 'http://10.0.2.2:3001';
  }
  return 'http://localhost:3001';
}

export function setAuthToken(token: string | null): void {
  currentAuthToken = token;
}

export function getAuthToken(): string | null {
  return currentAuthToken;
}

export function normalizePost(raw: RawPostItem): IPostItem {
  const rawId = raw.id ?? raw._id ?? raw.post_id;
  const resolvedId =
    typeof rawId === 'string' && rawId.trim().length > 0
      ? rawId.trim()
      : typeof rawId === 'number' && Number.isFinite(rawId)
        ? String(rawId)
        : '';
  const fallbackOid =
    typeof raw._id === 'string' && raw._id.trim().length > 0
      ? raw._id.trim()
      : resolvedId || raw.slug || raw.title || '';

  const rawAuthorProfile = raw.authorProfile;
  const authorProfile: IPostAuthorProfile | undefined =
    rawAuthorProfile &&
    typeof rawAuthorProfile === 'object' &&
    (typeof rawAuthorProfile.id === 'string' || typeof rawAuthorProfile.username === 'string')
      ? {
          id: typeof rawAuthorProfile.id === 'string' ? rawAuthorProfile.id : '',
          username: typeof rawAuthorProfile.username === 'string' ? rawAuthorProfile.username : '',
          fullName: typeof rawAuthorProfile.fullName === 'string' ? rawAuthorProfile.fullName : '',
          avatarUrl:
            typeof rawAuthorProfile.avatarUrl === 'string' ? rawAuthorProfile.avatarUrl : '',
        }
      : undefined;

  return {
    id: resolvedId || fallbackOid,
    _id: String(fallbackOid),
    title: typeof raw.title === 'string' ? raw.title : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    content: typeof raw.content === 'string' ? raw.content : '',
    image: typeof raw.image === 'string' ? raw.image : '',
    categories: Array.isArray(raw.categories)
      ? raw.categories.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      : [],
    slug: typeof raw.slug === 'string' ? raw.slug : '',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
    user_id:
      typeof raw.user_id === 'string' && raw.user_id.trim().length > 0
        ? raw.user_id.trim()
        : undefined,
    author: typeof raw.author === 'string' ? raw.author : undefined,
    ...(authorProfile ? { authorProfile } : {}),
  };
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  token?: string | null;
  headers?: Record<string, string>;
}

async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, token, headers = {} } = options;
  const url = `${getApiBaseUrl()}${path}`;
  const effectiveToken = token !== undefined ? token : currentAuthToken;

  const finalHeaders: Record<string, string> = {
    Accept: 'application/json',
    ...headers,
  };

  if (body !== undefined) {
    finalHeaders['Content-Type'] = 'application/json';
  }

  if (effectiveToken) {
    finalHeaders.Authorization = `Bearer ${effectiveToken}`;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: finalHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network request failed';
    throw new ApiError(0, msg, err);
  }

  const rawText = await response.text();
  let parsed: unknown = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = rawText;
    }
  }

  if (!response.ok) {
    const obj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    const errMsg =
      (typeof obj?.message === 'string' && obj.message) ||
      (typeof obj?.error === 'string' && obj.error) ||
      (typeof obj?.title === 'string' && obj.title) ||
      (typeof parsed === 'string' && parsed.trim()) ||
      `Request failed with status ${response.status}`;
    throw new ApiError(response.status, errMsg, parsed);
  }

  return parsed as T;
}

export async function getHealth(): Promise<IHealthResponse> {
  return apiRequest<IHealthResponse>(API_ENDPOINTS.HEALTH);
}

export async function getAbout(): Promise<IAboutResponse> {
  return apiRequest<IAboutResponse>(API_ENDPOINTS.ABOUT);
}

interface RawPostListResponse {
  posts?: RawPostItem[];
  totalPosts?: number;
  totalPage?: number;
  currentPage?: number;
}

export async function getPosts(pageNumber = 1, pageSize = 6): Promise<IPostList> {
  const query = `?pageNumber=${encodeURIComponent(String(pageNumber))}&pageSize=${encodeURIComponent(String(pageSize))}`;
  const raw = await apiRequest<RawPostListResponse>(`${API_ENDPOINTS.POSTS}${query}`);
  const posts = Array.isArray(raw?.posts) ? raw.posts.map(normalizePost) : [];
  const totalPosts = typeof raw?.totalPosts === 'number' ? raw.totalPosts : posts.length;
  const totalPage =
    typeof raw?.totalPage === 'number' && raw.totalPage > 0
      ? raw.totalPage
      : Math.max(1, Math.ceil(totalPosts / Math.max(1, pageSize)));
  const currentPage =
    typeof raw?.currentPage === 'number' && raw.currentPage > 0 ? raw.currentPage : pageNumber;

  return {
    posts,
    totalPosts,
    totalPage,
    currentPage,
  };
}

export async function getPostDetail(slugOrTitle: string): Promise<IPostItem> {
  const raw = await apiRequest<RawPostItem>(
    `${API_ENDPOINTS.POSTS}/${encodeURIComponent(slugOrTitle)}`,
  );
  return normalizePost(raw);
}

interface RawCreatePostResponse {
  message?: string;
  post?: RawPostItem;
}

export async function createPost(
  payload: ICreatePostPayload,
  token?: string,
): Promise<ICreatePostResponse> {
  const raw = await apiRequest<RawCreatePostResponse>(API_ENDPOINTS.POSTS, {
    method: 'POST',
    body: payload,
    token,
  });
  return {
    message: raw?.message ?? 'Post created successfully',
    post: normalizePost(raw?.post ?? {}),
  };
}

export async function getCategories(query: string): Promise<string[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }
  const raw = await apiRequest<unknown>(
    `${API_ENDPOINTS.CATEGORIES}/${encodeURIComponent(trimmed)}`,
  );
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

export async function registerUser(payload: ICreateAccountPayload): Promise<IRegisterResponse> {
  return apiRequest<IRegisterResponse>(API_ENDPOINTS.CREATE_USER, {
    method: 'POST',
    body: payload,
  });
}

export async function loginUser(payload: ILoginPayload): Promise<ILoginResponse> {
  return apiRequest<ILoginResponse>(API_ENDPOINTS.LOGIN, {
    method: 'POST',
    body: payload,
  });
}

export async function getProfile(token?: string): Promise<IUserProfile> {
  return apiRequest<IUserProfile>(API_ENDPOINTS.PROFILE, {
    method: 'GET',
    token,
  });
}

export async function logoutAuth(): Promise<ILogoutResponse> {
  return apiRequest<ILogoutResponse>(API_ENDPOINTS.AUTH_LOGOUT, {
    method: 'GET',
  });
}

export function getAuthentikUrl(): string {
  const base = getApiBaseUrl();
  return `${base}${API_ENDPOINTS.AUTH_AUTHENTIK}`;
}

export function normalizeComment(raw: Partial<ICommentItem> | null | undefined): ICommentItem {
  const replies = Array.isArray(raw?.replies) ? raw.replies.map((r) => normalizeComment(r)) : [];
  return {
    id: typeof raw?.id === 'string' ? raw.id : '',
    postId: typeof raw?.postId === 'string' ? raw.postId : '',
    postSlug: typeof raw?.postSlug === 'string' ? raw.postSlug : '',
    parentId: typeof raw?.parentId === 'string' && raw.parentId ? raw.parentId : null,
    replyToCommentId:
      typeof raw?.replyToCommentId === 'string' && raw.replyToCommentId
        ? raw.replyToCommentId
        : null,
    replyToUser:
      raw?.replyToUser && typeof raw.replyToUser === 'object'
        ? {
            id: typeof raw.replyToUser.id === 'string' ? raw.replyToUser.id : '',
            username: typeof raw.replyToUser.username === 'string' ? raw.replyToUser.username : '',
            fullName: typeof raw.replyToUser.fullName === 'string' ? raw.replyToUser.fullName : '',
          }
        : null,
    author: {
      id: typeof raw?.author?.id === 'string' ? raw.author.id : '',
      username: typeof raw?.author?.username === 'string' ? raw.author.username : 'unknown',
      fullName: typeof raw?.author?.fullName === 'string' ? raw.author.fullName : '',
      avatarUrl: typeof raw?.author?.avatarUrl === 'string' ? raw.author.avatarUrl : '',
    },
    content: typeof raw?.content === 'string' ? raw.content : '',
    mentionedUsernames: Array.isArray(raw?.mentionedUsernames)
      ? raw.mentionedUsernames.filter((u): u is string => typeof u === 'string' && u.length > 0)
      : [],
    likeCount: typeof raw?.likeCount === 'number' && Number.isFinite(raw.likeCount) ? raw.likeCount : 0,
    hasLiked: Boolean(raw?.hasLiked),
    isOwner: Boolean(raw?.isOwner),
    createdAt: typeof raw?.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : '',
    replies,
  };
}

function countCommentTree(comments: ICommentItem[]): number {
  return comments.reduce((acc, item) => acc + 1 + countCommentTree(item.replies ?? []), 0);
}

export async function getPostComments(
  postRef: string,
  token?: string,
): Promise<ICommentListResponse> {
  const raw = await apiRequest<Partial<ICommentListResponse>>(
    `${API_ENDPOINTS.POSTS}/${encodeURIComponent(postRef)}/comments`,
    { method: 'GET', token },
  );
  const comments = Array.isArray(raw?.comments) ? raw.comments.map((c) => normalizeComment(c)) : [];
  const totalCount =
    typeof raw?.totalCount === 'number' && Number.isFinite(raw.totalCount)
      ? raw.totalCount
      : countCommentTree(comments);

  return {
    postId: typeof raw?.postId === 'string' ? raw.postId : '',
    postSlug: typeof raw?.postSlug === 'string' ? raw.postSlug : postRef,
    totalCount,
    comments,
  };
}

export async function createPostComment(
  postRef: string,
  payload: ICreateCommentPayload,
  token?: string,
): Promise<ICommentMutationResponse> {
  const body: Record<string, string> = {
    content: payload.content,
  };
  if (typeof payload.parentId === 'string' && payload.parentId.trim().length > 0) {
    body.parentId = payload.parentId.trim();
  }
  if (typeof payload.replyToCommentId === 'string' && payload.replyToCommentId.trim().length > 0) {
    body.replyToCommentId = payload.replyToCommentId.trim();
  }

  const raw = await apiRequest<Partial<ICommentMutationResponse>>(
    `${API_ENDPOINTS.POSTS}/${encodeURIComponent(postRef)}/comments`,
    {
      method: 'POST',
      body,
      token,
    },
  );
  return {
    message: typeof raw?.message === 'string' ? raw.message : 'Comment posted successfully',
    comment: normalizeComment(raw?.comment),
  };
}

export async function updateComment(
  commentId: string,
  content: string,
  token?: string,
): Promise<ICommentMutationResponse> {
  const raw = await apiRequest<Partial<ICommentMutationResponse>>(
    `${API_ENDPOINTS.COMMENTS}/${encodeURIComponent(commentId)}`,
    {
      method: 'PUT',
      body: { content },
      token,
    },
  );
  return {
    message: typeof raw?.message === 'string' ? raw.message : 'Comment updated successfully',
    comment: normalizeComment(raw?.comment),
  };
}

export async function deleteComment(
  commentId: string,
  token?: string,
): Promise<ICommentDeleteResponse> {
  const raw = await apiRequest<Partial<ICommentDeleteResponse>>(
    `${API_ENDPOINTS.COMMENTS}/${encodeURIComponent(commentId)}`,
    {
      method: 'DELETE',
      token,
    },
  );
  return {
    message: typeof raw?.message === 'string' ? raw.message : 'Comment deleted successfully',
    deletedIds: Array.isArray(raw?.deletedIds)
      ? raw.deletedIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : [commentId],
  };
}

export async function toggleCommentLike(
  commentId: string,
  token?: string,
): Promise<ICommentLikeResponse> {
  const raw = await apiRequest<Partial<ICommentLikeResponse>>(
    `${API_ENDPOINTS.COMMENTS}/${encodeURIComponent(commentId)}/like`,
    {
      method: 'POST',
      token,
    },
  );
  return {
    commentId: typeof raw?.commentId === 'string' ? raw.commentId : commentId,
    likeCount: typeof raw?.likeCount === 'number' && Number.isFinite(raw.likeCount) ? raw.likeCount : 0,
    hasLiked: Boolean(raw?.hasLiked),
  };
}

function normalizeNotification(
  raw: Partial<INotificationItem> | null | undefined,
): INotificationItem {
  const kind =
    raw?.kind === 'reply' ||
    raw?.kind === 'mention' ||
    raw?.kind === 'post_comment' ||
    raw?.kind === 'comment_like'
      ? raw.kind
      : 'post_comment';

  return {
    id: typeof raw?.id === 'string' ? raw.id : '',
    kind,
    actor: {
      id: typeof raw?.actor?.id === 'string' ? raw.actor.id : '',
      username: typeof raw?.actor?.username === 'string' ? raw.actor.username : 'unknown',
      fullName: typeof raw?.actor?.fullName === 'string' ? raw.actor.fullName : '',
      avatarUrl: typeof raw?.actor?.avatarUrl === 'string' ? raw.actor.avatarUrl : '',
    },
    postId: typeof raw?.postId === 'string' ? raw.postId : '',
    postSlug: typeof raw?.postSlug === 'string' ? raw.postSlug : '',
    postTitle: typeof raw?.postTitle === 'string' ? raw.postTitle : '',
    commentId: typeof raw?.commentId === 'string' ? raw.commentId : '',
    preview: typeof raw?.preview === 'string' ? raw.preview : '',
    isRead: Boolean(raw?.isRead),
    createdAt: typeof raw?.createdAt === 'string' ? raw.createdAt : '',
  };
}

export async function getNotifications(
  limit = 30,
  token?: string,
): Promise<INotificationListResponse> {
  const raw = await apiRequest<Partial<INotificationListResponse>>(
    `${API_ENDPOINTS.NOTIFICATIONS}?limit=${encodeURIComponent(String(limit))}`,
    { method: 'GET', token },
  );
  const notifications = Array.isArray(raw?.notifications)
    ? raw.notifications.map((n) => normalizeNotification(n))
    : [];
  const unreadCount =
    typeof raw?.unreadCount === 'number' && Number.isFinite(raw.unreadCount)
      ? raw.unreadCount
      : notifications.filter((n) => !n.isRead).length;

  return {
    unreadCount,
    notifications,
  };
}

export async function markNotificationRead(
  notificationId: string,
  token?: string,
): Promise<INotificationReadResponse> {
  const raw = await apiRequest<Partial<INotificationReadResponse>>(
    `${API_ENDPOINTS.NOTIFICATIONS}/${encodeURIComponent(notificationId)}/read`,
    {
      method: 'PATCH',
      token,
    },
  );
  return {
    id: typeof raw?.id === 'string' ? raw.id : notificationId,
    isRead: raw?.isRead !== undefined ? Boolean(raw.isRead) : true,
    unreadCount:
      typeof raw?.unreadCount === 'number' && Number.isFinite(raw.unreadCount)
        ? raw.unreadCount
        : 0,
  };
}

export async function markAllNotificationsRead(
  token?: string,
): Promise<INotificationsReadAllResponse> {
  const raw = await apiRequest<Partial<INotificationsReadAllResponse>>(
    `${API_ENDPOINTS.NOTIFICATIONS}/read-all`,
    {
      method: 'POST',
      token,
    },
  );
  return {
    unreadCount:
      typeof raw?.unreadCount === 'number' && Number.isFinite(raw.unreadCount)
        ? raw.unreadCount
        : 0,
  };
}

export function getPostCommentsStreamUrl(postRef: string): string {
  return `${getApiBaseUrl()}${API_ENDPOINTS.POSTS}/${encodeURIComponent(postRef)}/comments/stream`;
}

export function getNotificationsStreamUrl(token: string): string {
  return `${getApiBaseUrl()}${API_ENDPOINTS.NOTIFICATIONS}/stream?token=${encodeURIComponent(token)}`;
}

export function subscribePostComments(
  postRef: string,
  onEvent: (payload: CommentStreamPayload) => void,
  onStatusChange?: (connected: boolean) => void,
): () => void {
  const trimmedRef = postRef.trim();
  if (!trimmedRef || typeof EventSource === 'undefined') {
    onStatusChange?.(false);
    return () => {};
  }

  let es: EventSource | null = null;
  try {
    es = new EventSource(getPostCommentsStreamUrl(trimmedRef));
  } catch {
    onStatusChange?.(false);
    return () => {};
  }

  const handleConnected = () => {
    onStatusChange?.(true);
  };

  const handleComment = (event: Event) => {
    const msg = event as MessageEvent;
    if (typeof msg.data !== 'string' || !msg.data) {
      return;
    }
    try {
      const parsed = JSON.parse(msg.data) as Partial<CommentStreamPayload>;
      if (!parsed || typeof parsed.kind !== 'string') {
        return;
      }
      onEvent({
        kind: parsed.kind,
        postId: typeof parsed.postId === 'string' ? parsed.postId : '',
        postSlug: typeof parsed.postSlug === 'string' ? parsed.postSlug : trimmedRef,
        commentId: typeof parsed.commentId === 'string' ? parsed.commentId : '',
        parentId: typeof parsed.parentId === 'string' ? parsed.parentId : null,
        comment: parsed.comment ? normalizeComment(parsed.comment) : null,
        deletedIds: Array.isArray(parsed.deletedIds)
          ? parsed.deletedIds.filter((id): id is string => typeof id === 'string')
          : undefined,
        likeCount:
          typeof parsed.likeCount === 'number' && Number.isFinite(parsed.likeCount)
            ? parsed.likeCount
            : null,
        actorUserId: typeof parsed.actorUserId === 'string' ? parsed.actorUserId : '',
      });
    } catch {
      // ignore malformed SSE payloads
    }
  };

  es.onopen = handleConnected;
  es.onerror = () => {
    onStatusChange?.(false);
  };
  es.addEventListener('connected', handleConnected);
  es.addEventListener('comment', handleComment);

  return () => {
    if (!es) {
      return;
    }
    try {
      es.removeEventListener('connected', handleConnected);
      es.removeEventListener('comment', handleComment);
      es.close();
    } catch {
      // ignore close errors
    }
    onStatusChange?.(false);
  };
}

export function subscribeNotifications(
  token: string,
  onEvent: (payload: NotificationStreamPayload) => void,
  onStatusChange?: (connected: boolean) => void,
  onConnected?: (unreadCount: number) => void,
): () => void {
  const trimmedToken = token.trim();
  if (!trimmedToken || typeof EventSource === 'undefined') {
    onStatusChange?.(false);
    return () => {};
  }

  let es: EventSource | null = null;
  try {
    es = new EventSource(getNotificationsStreamUrl(trimmedToken));
  } catch {
    onStatusChange?.(false);
    return () => {};
  }

  const handleOpen = () => {
    onStatusChange?.(true);
  };

  const handleConnected = (event: Event) => {
    onStatusChange?.(true);
    const msg = event as MessageEvent;
    if (typeof msg.data === 'string' && msg.data) {
      try {
        const parsed = JSON.parse(msg.data) as { unreadCount?: number };
        if (typeof parsed?.unreadCount === 'number' && Number.isFinite(parsed.unreadCount)) {
          onConnected?.(parsed.unreadCount);
        }
      } catch {
        // ignore malformed connected payload
      }
    }
  };

  const handleNotification = (event: Event) => {
    const msg = event as MessageEvent;
    if (typeof msg.data !== 'string' || !msg.data) {
      return;
    }
    try {
      const parsed = JSON.parse(msg.data) as Partial<NotificationStreamPayload>;
      if (!parsed || typeof parsed.kind !== 'string') {
        return;
      }
      onEvent({
        kind: parsed.kind,
        unreadCount:
          typeof parsed.unreadCount === 'number' && Number.isFinite(parsed.unreadCount)
            ? parsed.unreadCount
            : 0,
        notification: parsed.notification ? normalizeNotification(parsed.notification) : null,
        notificationId:
          typeof parsed.notificationId === 'string' ? parsed.notificationId : null,
      });
    } catch {
      // ignore malformed SSE payloads
    }
  };

  es.onopen = handleOpen;
  es.onerror = () => {
    onStatusChange?.(false);
  };
  es.addEventListener('connected', handleConnected);
  es.addEventListener('notification', handleNotification);

  return () => {
    if (!es) {
      return;
    }
    try {
      es.removeEventListener('connected', handleConnected);
      es.removeEventListener('notification', handleNotification);
      es.close();
    } catch {
      // ignore close errors
    }
    onStatusChange?.(false);
  };
}

function normalizeChatUser(
  raw: Partial<IChatUserDirectory> | null | undefined,
): IChatUserDirectory {
  return {
    id: typeof raw?.id === 'string' ? raw.id : '',
    username: typeof raw?.username === 'string' ? raw.username : 'unknown',
    fullName: typeof raw?.fullName === 'string' ? raw.fullName : '',
    avatarUrl: typeof raw?.avatarUrl === 'string' ? raw.avatarUrl : '',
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
    image: typeof raw.image === 'string' ? raw.image : '',
    categories: Array.isArray(raw.categories)
      ? raw.categories.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      : [],
    authorUsername: typeof raw.authorUsername === 'string' ? raw.authorUsername : '',
    authorFullName: typeof raw.authorFullName === 'string' ? raw.authorFullName : '',
  };
}

export function normalizeChatMessage(
  raw: Partial<IChatMessage> | null | undefined,
): IChatMessage {
  return {
    id: typeof raw?.id === 'string' ? raw.id : '',
    conversationId: typeof raw?.conversationId === 'string' ? raw.conversationId : '',
    sender: normalizeChatUser(raw?.sender),
    content: typeof raw?.content === 'string' ? raw.content : '',
    sharedPost: normalizeSharedPost(raw?.sharedPost),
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

  return {
    id: typeof raw?.id === 'string' ? raw.id : '',
    kind,
    title: typeof raw?.title === 'string' && raw.title.trim() ? raw.title : fallbackTitle,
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

export async function getChatUsers(
  query = '',
  limit = 20,
  token?: string,
): Promise<IChatUsersResponse> {
  const q = encodeURIComponent(query.trim());
  const raw = await apiRequest<Partial<IChatUsersResponse>>(
    `${API_ENDPOINTS.CHAT}/users?q=${q}&limit=${encodeURIComponent(String(limit))}`,
    { method: 'GET', token },
  );
  return {
    users: Array.isArray(raw?.users) ? raw.users.map((u) => normalizeChatUser(u)) : [],
  };
}

export async function getChatConversations(
  limit = 50,
  token?: string,
): Promise<IChatConversationsResponse> {
  const raw = await apiRequest<Partial<IChatConversationsResponse>>(
    `${API_ENDPOINTS.CHAT}/conversations?limit=${encodeURIComponent(String(limit))}`,
    { method: 'GET', token },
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

export async function createGroupChat(
  title: string,
  memberIds: string[],
  token?: string,
): Promise<IChatConversationResponse> {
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

export async function addGroupMembers(
  conversationId: string,
  memberIds: string[],
  token?: string,
): Promise<IChatConversationResponse> {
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

export async function getChatMessages(
  conversationId: string,
  limit = 50,
  token?: string,
): Promise<IChatMessagesResponse> {
  const raw = await apiRequest<Partial<IChatMessagesResponse>>(
    `${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(conversationId)}/messages?limit=${encodeURIComponent(String(limit))}`,
    { method: 'GET', token },
  );
  return {
    conversation: normalizeChatConversation(raw?.conversation),
    messages: Array.isArray(raw?.messages)
      ? raw.messages.map((m) => normalizeChatMessage(m))
      : [],
  };
}

export async function sendChatMessage(
  conversationId: string,
  payload: ISendChatMessagePayload,
  token?: string,
): Promise<ISendChatMessageResponse> {
  const body: Record<string, string> = {};
  if (typeof payload.content === 'string' && payload.content.trim().length > 0) {
    body.content = payload.content.trim();
  }
  if (typeof payload.sharedPostRef === 'string' && payload.sharedPostRef.trim().length > 0) {
    body.sharedPostRef = payload.sharedPostRef.trim();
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

export function getChatStreamUrl(token: string): string {
  return `${getApiBaseUrl()}${API_ENDPOINTS.CHAT}/stream?token=${encodeURIComponent(token)}`;
}

export function subscribeChatStream(
  token: string,
  onEvent: (payload: ChatStreamPayload) => void,
  onStatusChange?: (connected: boolean) => void,
  onConnected?: (totalUnread: number) => void,
): () => void {
  const trimmedToken = token.trim();
  if (!trimmedToken || typeof EventSource === 'undefined') {
    onStatusChange?.(false);
    return () => {};
  }

  let es: EventSource | null = null;
  try {
    es = new EventSource(getChatStreamUrl(trimmedToken));
  } catch {
    onStatusChange?.(false);
    return () => {};
  }

  const handleOpen = () => {
    onStatusChange?.(true);
  };

  const handleConnected = (event: Event) => {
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

  const handleChat = (event: Event) => {
    const msg = event as MessageEvent;
    if (typeof msg.data !== 'string' || !msg.data) {
      return;
    }
    try {
      const parsed = JSON.parse(msg.data) as Partial<ChatStreamPayload>;
      if (!parsed || typeof parsed.kind !== 'string') {
        return;
      }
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
        conversationId:
          typeof parsed.conversationId === 'string' ? parsed.conversationId : null,
        readerUserId: typeof parsed.readerUserId === 'string' ? parsed.readerUserId : null,
        lastReadAt: typeof parsed.lastReadAt === 'string' ? parsed.lastReadAt : null,
      });
    } catch {
      // ignore malformed SSE payloads
    }
  };

  es.onopen = handleOpen;
  es.onerror = () => {
    onStatusChange?.(false);
  };
  es.addEventListener('connected', handleConnected);
  es.addEventListener('chat', handleChat);

  return () => {
    if (!es) {
      return;
    }
    try {
      es.removeEventListener('connected', handleConnected);
      es.removeEventListener('chat', handleChat);
      es.close();
    } catch {
      // ignore close errors
    }
    onStatusChange?.(false);
  };
}
