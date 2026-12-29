import type {
  CommentStreamPayload,
  ICommentDeleteResponse,
  ICommentItem,
  ICommentLikeResponse,
  ICommentListResponse,
  ICommentMutationResponse,
  ICreateCommentPayload,
  INotificationItem,
  INotificationListResponse,
  INotificationReadResponse,
  INotificationsReadAllResponse,
  NotificationStreamPayload,
} from '../types/models';
import {
  API_ENDPOINTS,
  COMMENT_POLL_INTERVAL_MS,
  EVENT_SOURCE_OPEN,
  NOTIFICATION_POLL_INTERVAL_MS,
  SSE_ERROR_FALLBACK_THRESHOLD,
  apiRequest,
  getApiBaseUrl,
  getAuthToken,
  isEventSourceClosed,
  resolveEventSource,
  resolveMediaUrl,
} from './runtime';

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
      avatarUrl: resolveMediaUrl(raw?.author?.avatarUrl),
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

function flattenComments(comments: ICommentItem[]): ICommentItem[] {
  const flat: ICommentItem[] = [];
  for (const item of comments) {
    flat.push(item);
    if (Array.isArray(item.replies) && item.replies.length > 0) {
      flat.push(...flattenComments(item.replies));
    }
  }
  return flat;
}

export async function getPostComments(
  postRef: string,
  token?: string,
): Promise<ICommentListResponse> {
  'background only';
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
  'background only';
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
  'background only';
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
  'background only';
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
  'background only';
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
      avatarUrl: resolveMediaUrl(raw?.actor?.avatarUrl),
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
  'background only';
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
  'background only';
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
  'background only';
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
  onResync?: () => void,
): () => void {
  'background only';
  const trimmedRef = postRef.trim();
  if (!trimmedRef) {
    onStatusChange?.(false);
    return () => {};
  }

  let disposed = false;
  let es: EventSource | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let pollInFlight = false;
  let consecutiveErrors = 0;

  const knownComments = new Map<string, { content: string; likeCount: number; updatedAt: string }>();
  let hasPollBaseline = false;

  const stopPolling = () => {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const runCommentPoll = async () => {
    if (disposed || pollInFlight) {
      return;
    }
    pollInFlight = true;
    try {
      const res = await getPostComments(trimmedRef);
      if (disposed) {
        return;
      }
      onStatusChange?.(true);

      const flat = flattenComments(res.comments);
      const nextIds = new Set<string>();

      for (const item of flat) {
        if (!item.id) {
          continue;
        }
        nextIds.add(item.id);
        const prev = knownComments.get(item.id);
        if (!prev) {
          onEvent({
            kind: 'comment_created',
            postId: res.postId,
            postSlug: res.postSlug || trimmedRef,
            commentId: item.id,
            parentId: item.parentId,
            comment: item,
            actorUserId: item.author.id,
          });
        } else {
          if (prev.content !== item.content || prev.updatedAt !== item.updatedAt) {
            onEvent({
              kind: 'comment_updated',
              postId: res.postId,
              postSlug: res.postSlug || trimmedRef,
              commentId: item.id,
              parentId: item.parentId,
              comment: item,
              actorUserId: item.author.id,
            });
          }
          if (prev.likeCount !== item.likeCount) {
            onEvent({
              kind: 'comment_liked',
              postId: res.postId,
              postSlug: res.postSlug || trimmedRef,
              commentId: item.id,
              parentId: item.parentId,
              likeCount: item.likeCount,
              actorUserId: item.author.id,
            });
          }
        }
        knownComments.set(item.id, {
          content: item.content,
          likeCount: item.likeCount,
          updatedAt: item.updatedAt,
        });
      }

      if (hasPollBaseline) {
        const removedIds: string[] = [];
        for (const existingId of knownComments.keys()) {
          if (!nextIds.has(existingId)) {
            removedIds.push(existingId);
          }
        }
        if (removedIds.length > 0) {
          for (const id of removedIds) {
            knownComments.delete(id);
          }
          onEvent({
            kind: 'comment_deleted',
            postId: res.postId,
            postSlug: res.postSlug || trimmedRef,
            commentId: removedIds[0],
            deletedIds: removedIds,
            actorUserId: '',
          });
        }
      }
      hasPollBaseline = true;
    } catch {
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
        void runCommentPoll();
      }, COMMENT_POLL_INTERVAL_MS);
    }
    if (immediate) {
      void runCommentPoll();
    }
  };

  const EventSourceCtor = resolveEventSource();
  if (!EventSourceCtor) {
    onStatusChange?.(false);
    startPolling();
    return () => {
      disposed = true;
      stopPolling();
      onStatusChange?.(false);
    };
  }

  try {
    es = new EventSourceCtor(getPostCommentsStreamUrl(trimmedRef));
  } catch {
    onStatusChange?.(false);
    startPolling();
    return () => {
      disposed = true;
      stopPolling();
      onStatusChange?.(false);
    };
  }

  const handleConnected = () => {
    if (disposed) {
      return;
    }
    consecutiveErrors = 0;
    stopPolling();
    onStatusChange?.(true);
  };

  const handleResync = () => {
    if (disposed) {
      return;
    }
    if (onResync) {
      onResync();
      return;
    }
    void runCommentPoll();
  };

  const handleComment = (event: Event) => {
    if (disposed) {
      return;
    }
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

  const closeEventSource = () => {
    if (!es) {
      return;
    }
    const activeEs = es;
    es = null;
    try {
      activeEs.onopen = null;
      activeEs.onerror = null;
      activeEs.removeEventListener('connected', handleConnected);
      activeEs.removeEventListener('comment', handleComment);
      activeEs.removeEventListener('resync', handleResync);
      activeEs.close();
    } catch {
      // ignore close errors
    }
  };

  es.onopen = handleConnected;
  es.onerror = () => {
    if (disposed) {
      return;
    }
    consecutiveErrors += 1;
    onStatusChange?.(false);
    if (isEventSourceClosed(es)) {
      closeEventSource();
      startPolling(true);
      return;
    }
    if (consecutiveErrors >= SSE_ERROR_FALLBACK_THRESHOLD) {
      startPolling(true);
    }
  };
  es.addEventListener('connected', handleConnected);
  es.addEventListener('comment', handleComment);
  es.addEventListener('resync', handleResync);

  return () => {
    disposed = true;
    stopPolling();
    closeEventSource();
    onStatusChange?.(false);
  };
}

export function subscribeNotifications(
  token: string,
  onEvent: (payload: NotificationStreamPayload) => void,
  onStatusChange?: (connected: boolean) => void,
  onConnected?: (unreadCount: number) => void,
  onResync?: () => void,
): () => void {
  'background only';
  const trimmedToken = token.trim();
  if (!trimmedToken) {
    onStatusChange?.(false);
    return () => {};
  }

  let disposed = false;
  let es: EventSource | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let pollInFlight = false;
  let consecutiveErrors = 0;

  const knownNotifications = new Map<string, boolean>();

  const stopPolling = () => {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const runNotificationPoll = async () => {
    if (disposed || pollInFlight) {
      return;
    }
    pollInFlight = true;
    try {
      const res = await getNotifications(30, trimmedToken);
      if (disposed) {
        return;
      }
      onStatusChange?.(true);
      onConnected?.(res.unreadCount);

      // Process oldest -> newest so prepending in consumer keeps newest on top
      const ordered = [...res.notifications].reverse();
      for (const item of ordered) {
        if (!item.id) {
          continue;
        }
        const prevRead = knownNotifications.get(item.id);
        if (prevRead === undefined) {
          onEvent({
            kind: 'notification_created',
            unreadCount: res.unreadCount,
            notification: item,
            notificationId: item.id,
          });
        } else if (!prevRead && item.isRead) {
          onEvent({
            kind: 'notification_read',
            unreadCount: res.unreadCount,
            notification: null,
            notificationId: item.id,
          });
        }
        knownNotifications.set(item.id, item.isRead);
      }
    } catch {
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
        void runNotificationPoll();
      }, NOTIFICATION_POLL_INTERVAL_MS);
    }
    if (immediate) {
      void runNotificationPoll();
    }
  };

  const EventSourceCtor = resolveEventSource();
  if (!EventSourceCtor) {
    onStatusChange?.(false);
    startPolling();
    return () => {
      disposed = true;
      stopPolling();
      onStatusChange?.(false);
    };
  }

  try {
    es = new EventSourceCtor(getNotificationsStreamUrl(trimmedToken));
  } catch {
    onStatusChange?.(false);
    startPolling();
    return () => {
      disposed = true;
      stopPolling();
      onStatusChange?.(false);
    };
  }

  const handleOpen = () => {
    if (disposed) {
      return;
    }
    consecutiveErrors = 0;
    stopPolling();
    onStatusChange?.(true);
  };

  const handleConnected = (event: Event) => {
    if (disposed) {
      return;
    }
    consecutiveErrors = 0;
    stopPolling();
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

  const handleResync = () => {
    if (disposed) {
      return;
    }
    if (onResync) {
      onResync();
      return;
    }
    void runNotificationPoll();
  };

  const handleNotification = (event: Event) => {
    if (disposed) {
      return;
    }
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

  const closeEventSource = () => {
    if (!es) {
      return;
    }
    const activeEs = es;
    es = null;
    try {
      activeEs.onopen = null;
      activeEs.onerror = null;
      activeEs.removeEventListener('connected', handleConnected);
      activeEs.removeEventListener('notification', handleNotification);
      activeEs.removeEventListener('resync', handleResync);
      activeEs.close();
    } catch {
      // ignore close errors
    }
  };

  es.onopen = handleOpen;
  es.onerror = () => {
    if (disposed) {
      return;
    }
    consecutiveErrors += 1;
    onStatusChange?.(false);
    if (isEventSourceClosed(es)) {
      closeEventSource();
      startPolling(true);
      return;
    }
    if (consecutiveErrors >= SSE_ERROR_FALLBACK_THRESHOLD) {
      startPolling(true);
    }
  };
  es.addEventListener('connected', handleConnected);
  es.addEventListener('notification', handleNotification);
  es.addEventListener('resync', handleResync);

  return () => {
    disposed = true;
    stopPolling();
    closeEventSource();
    onStatusChange?.(false);
  };
}

