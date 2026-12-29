import { useCallback, useRef } from '@lynx-js/react';

import {
  getLynxRuntime,
  isChatImageAttachment,
  isChatVideoAttachment,
  resolveChatAttachmentUrl,
  resolveMediaUrl,
} from '../../api/client';
import type { NavIconName } from '../../components/NavIcons';
import { getStickerLocalizedLabel } from '../../lib/chatStickers';
import type {
  IChatConversation,
  IChatMessage,
  IChatParticipant,
  IChatReactionSummary,
  IChatReplyAttachmentPreview,
  IChatReplyPreview,
  IChatUserDirectory,
  IChatUserPresence,
  LanguageCode,
  PresenceClientKind,
} from '../../types/models';
import { getAuthorInitials, type TranslateFn } from '../../utils/time';
import {
  MESSAGE_BURST_WINDOW_MS,
  SHEET_SWIPE_DISMISS_THRESHOLD_PX,
  type GlobalEventEmitterLike,
  type ImeInsetsPayload,
  type MessagePressEventLike,
  type ReplyPreviewDisplaySummary,
  type ScrollContainerElementLike,
  type SelectorQueryRuntimeLike,
  type SheetTouchEventLike,
} from './chatTypes';

// Render-time display helpers (must remain callable on both MTS and BTS)

export function parseMessageTimestampMs(iso: string | undefined): number | null {
  if (!iso) {
    return null;
  }
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getFileExtensionLabel(fileName: string, mimeType: string): string {
  const dotIdx = fileName.lastIndexOf('.');
  if (dotIdx > 0 && dotIdx < fileName.length - 1) {
    const ext = fileName.slice(dotIdx + 1).trim();
    if (ext.length > 0 && ext.length <= 8) {
      return ext.toUpperCase();
    }
  }
  const slashIdx = mimeType.indexOf('/');
  if (slashIdx > 0 && slashIdx < mimeType.length - 1) {
    return mimeType.slice(slashIdx + 1, slashIdx + 9).toUpperCase();
  }
  return 'FILE';
}

export function areMessagesInSameBurst(
  a: IChatMessage | undefined,
  b: IChatMessage | undefined,
): boolean {
  if (!a || !b) {
    return false;
  }
  if (!a.sender.id || a.sender.id !== b.sender.id) {
    return false;
  }
  if (a.sharedPost || b.sharedPost) {
    return false;
  }
  if ((a.attachments && a.attachments.length > 0) || (b.attachments && b.attachments.length > 0)) {
    return false;
  }
  if (a.sticker || b.sticker) {
    return false;
  }
  if (a.replyTo || b.replyTo) {
    return false;
  }
  const tA = parseMessageTimestampMs(a.createdAt);
  const tB = parseMessageTimestampMs(b.createdAt);
  if (tA === null || tB === null) {
    return false;
  }
  return Math.abs(tA - tB) <= MESSAGE_BURST_WINDOW_MS;
}

export function resolveUserPresence(
  user:
    | Pick<IChatUserDirectory, 'id' | 'isOnline' | 'lastSeenAt' | 'onlineClients'>
    | null
    | undefined,
  presenceByUserId: Record<string, IChatUserPresence>,
): { isOnline: boolean; lastSeenAt: string | null; onlineClients: PresenceClientKind[] } {
  const live = user?.id ? presenceByUserId[user.id] : undefined;
  if (live) {
    return {
      isOnline: live.isOnline,
      lastSeenAt: live.lastSeenAt,
      onlineClients: live.onlineClients,
    };
  }
  return {
    isOnline: Boolean(user?.isOnline),
    lastSeenAt: typeof user?.lastSeenAt === 'string' && user.lastSeenAt ? user.lastSeenAt : null,
    onlineClients: Array.isArray(user?.onlineClients) ? user.onlineClients : [],
  };
}

export function resolveConversationDisplay(
  conv: IChatConversation,
  t: TranslateFn,
): {
  title: string;
  avatarUrl: string;
  initials: string;
  subtitle: string;
} {
  if (conv.kind === 'group') {
    const title = conv.title || t('chat.groupChatDefault');
    return {
      title,
      avatarUrl: resolveMediaUrl(conv.avatarUrl) || '',
      initials: getAuthorInitials(title, 'GR'),
      subtitle: '',
    };
  }
  const peer = conv.peerUser;
  const title = conv.title || peer?.fullName || peer?.username || t('chat.directChatDefault');
  return {
    title,
    avatarUrl: resolveMediaUrl(peer?.avatarUrl) || '',
    initials: getAuthorInitials(peer?.fullName || title, peer?.username || 'U'),
    subtitle: peer?.username ? `@${peer.username}` : '',
  };
}

export function resolveGroupMemberDisplayNameFromMap(
  isGroup: boolean,
  membersById: ReadonlyMap<string, IChatParticipant>,
  sender: IChatUserDirectory | null | undefined,
): string {
  if (!sender) {
    return '';
  }
  if (isGroup && sender.id) {
    const matched = membersById.get(sender.id);
    const memberNick = typeof matched?.nickname === 'string' ? matched.nickname.trim() : '';
    if (memberNick) {
      return memberNick;
    }
  }
  const senderNick = typeof sender.nickname === 'string' ? sender.nickname.trim() : '';
  if (senderNick) {
    return senderNick;
  }
  return sender.fullName || sender.username;
}

export function resolveGroupMemberDisplayName(
  conv: IChatConversation | null | undefined,
  sender: IChatUserDirectory | null | undefined,
): string {
  if (!sender) {
    return '';
  }
  if (conv?.kind === 'group' && sender.id) {
    const matched = conv.members.find((m) => m.id === sender.id);
    const memberNick = typeof matched?.nickname === 'string' ? matched.nickname.trim() : '';
    if (memberNick) {
      return memberNick;
    }
  }
  const senderNick = typeof sender.nickname === 'string' ? sender.nickname.trim() : '';
  if (senderNick) {
    return senderNick;
  }
  return sender.fullName || sender.username;
}

export function resolveReplyPreviewSummary(
  reply: IChatReplyPreview,
  t: TranslateFn,
  locale: LanguageCode,
  token: string | null,
): ReplyPreviewDisplaySummary {
  const trimmedContent = reply.content.trim();
  const firstAtt = reply.firstAttachment ?? null;
  const attachmentCount = reply.attachmentCount ?? (firstAtt ? 1 : 0);

  let thumbUrl = '';
  let iconName: NavIconName | null = null;

  if (reply.sticker) {
    thumbUrl = resolveMediaUrl(reply.sticker.url);
    iconName = 'sticker';
  } else if (firstAtt) {
    const isVideo = isChatVideoAttachment(firstAtt);
    const isImage = !isVideo && isChatImageAttachment(firstAtt);
    if (isImage) {
      thumbUrl = resolveChatAttachmentUrl(firstAtt.downloadUrl, token, { inline: true });
      iconName = 'image';
    } else if (isVideo) {
      iconName = 'video';
    } else {
      iconName = 'file';
    }
  } else if (reply.sharedPostTitle) {
    iconName = 'share';
  }

  if (trimmedContent.length > 0) {
    return { snippet: trimmedContent, iconName, thumbUrl };
  }
  if (reply.sticker) {
    return {
      snippet: t('chat.stickerPreview', {
        label: getStickerLocalizedLabel(reply.sticker, locale),
      }),
      iconName,
      thumbUrl,
    };
  }
  if (reply.sharedPostTitle) {
    return {
      snippet: `${t('chat.sharedPost')}: ${reply.sharedPostTitle}`,
      iconName,
      thumbUrl,
    };
  }
  if (firstAtt) {
    const isVideo = isChatVideoAttachment(firstAtt);
    const isImage = !isVideo && isChatImageAttachment(firstAtt);
    if (isImage) {
      return {
        snippet:
          attachmentCount > 1
            ? t('chat.quotePhotosCount', { count: attachmentCount })
            : t('chat.quotePhoto'),
        iconName,
        thumbUrl,
      };
    }
    if (isVideo) {
      return {
        snippet:
          attachmentCount > 1
            ? t('chat.quoteVideosCount', { count: attachmentCount })
            : t('chat.quoteVideo'),
        iconName,
        thumbUrl,
      };
    }
    return {
      snippet: firstAtt.fileName || t('chat.quoteFile'),
      iconName,
      thumbUrl,
    };
  }
  if (attachmentCount > 0) {
    return {
      snippet:
        attachmentCount > 1
          ? t('chat.quoteMediaCount', { count: attachmentCount })
          : t('chat.quoteFile'),
      iconName: 'file',
      thumbUrl: '',
    };
  }
  return {
    snippet: t('chat.quotedMessageFallback'),
    iconName: null,
    thumbUrl: '',
  };
}

// Background-only helpers (erased on Lynx Main Thread)

export function applyOptimisticReactionToggle(
  prev: IChatReactionSummary[],
  emoji: string,
  userId: string | null,
): IChatReactionSummary[] {
  'background only';
  const idx = prev.findIndex((item) => item.emoji === emoji);
  if (idx === -1) {
    return [
      ...prev,
      {
        emoji,
        count: 1,
        userIds: userId ? [userId] : [],
        reactedByMe: true,
      },
    ];
  }
  const existing = prev[idx];
  if (existing.reactedByMe) {
    const nextCount = Math.max(0, existing.count - 1);
    if (nextCount <= 0) {
      return prev.filter((_, i) => i !== idx);
    }
    const nextUsers = userId
      ? existing.userIds.filter((uid) => uid !== userId)
      : existing.userIds;
    return prev.map((item, i) =>
      i === idx
        ? { ...item, count: nextCount, userIds: nextUsers, reactedByMe: false }
        : item,
    );
  }
  const nextUsers =
    userId && !existing.userIds.includes(userId)
      ? [...existing.userIds, userId]
      : existing.userIds;
  return prev.map((item, i) =>
    i === idx
      ? { ...item, count: existing.count + 1, userIds: nextUsers, reactedByMe: true }
      : item,
  );
}

export function getChatGlobalEventEmitter(): GlobalEventEmitterLike | null {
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

export function extractImeInsetsPayload(raw: unknown): ImeInsetsPayload | null {
  'background only';
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (!first || typeof first !== 'object') {
    return null;
  }
  const rec = first as Record<string, unknown>;
  const rawBottom = rec.imeBottom ?? rec.imeBottomDp ?? rec.bottom ?? 0;
  const imeBottom =
    typeof rawBottom === 'number' && Number.isFinite(rawBottom) && rawBottom >= 0 ? rawBottom : 0;
  const imeVisible = Boolean(rec.imeVisible ?? rec.visible) || imeBottom > 0;
  const viewportHeight =
    typeof rec.viewportHeight === 'number' &&
    Number.isFinite(rec.viewportHeight) &&
    rec.viewportHeight > 0
      ? rec.viewportHeight
      : undefined;
  const previousViewportHeight =
    typeof rec.previousViewportHeight === 'number' &&
    Number.isFinite(rec.previousViewportHeight) &&
    rec.previousViewportHeight > 0
      ? rec.previousViewportHeight
      : undefined;
  const shrunk = typeof rec.shrunk === 'boolean' ? rec.shrunk : undefined;
  return {
    imeBottom,
    imeVisible,
    viewportHeight,
    previousViewportHeight,
    shrunk,
  };
}

export function isScrollableElementLike(node: unknown): node is ScrollContainerElementLike {
  'background only';
  return (
    Boolean(node) &&
    typeof node === 'object' &&
    typeof (node as ScrollContainerElementLike).scrollHeight === 'number' &&
    typeof (node as ScrollContainerElementLike).scrollTop === 'number'
  );
}

export function findChatScrollElement(): ScrollContainerElementLike | null {
  'background only';
  try {
    if (typeof document === 'undefined') {
      return null;
    }
    if (typeof document.getElementById === 'function') {
      const byId = document.getElementById('chat-messages-scroll');
      if (isScrollableElementLike(byId)) {
        return byId;
      }
    }
    if (typeof document.querySelector === 'function') {
      const bySelector = document.querySelector('#chat-messages-scroll, .chat-messages-scroll');
      if (isScrollableElementLike(bySelector)) {
        return bySelector;
      }
    }
    if (typeof document.querySelectorAll === 'function') {
      const lynxViews = document.querySelectorAll('lynx-view');
      for (let i = 0; i < lynxViews.length; i += 1) {
        const sr = (lynxViews[i] as HTMLElement & { shadowRoot?: ShadowRoot | null }).shadowRoot;
        if (sr && typeof sr.querySelector === 'function') {
          const inner = sr.querySelector('#chat-messages-scroll, .chat-messages-scroll');
          if (isScrollableElementLike(inner)) {
            return inner;
          }
        }
      }
    }
  } catch {
    // Ignore when DOM is unavailable (e.g. Lynx Web Worker background thread)
  }
  return null;
}

export function extractPressPoint(
  event?: MessagePressEventLike,
): { x: number | null; y: number | null } {
  'background only';
  if (!event || typeof event !== 'object') {
    return { x: null, y: null };
  }
  const firstTouch = event.touches?.[0] ?? event.changedTouches?.[0];
  const rawX =
    firstTouch?.x ??
    firstTouch?.clientX ??
    firstTouch?.pageX ??
    event.x ??
    event.clientX ??
    event.pageX ??
    event.detail?.x;
  const rawY =
    firstTouch?.y ??
    firstTouch?.clientY ??
    firstTouch?.pageY ??
    event.y ??
    event.clientY ??
    event.pageY ??
    event.detail?.y;
  return {
    x: typeof rawX === 'number' && Number.isFinite(rawX) ? rawX : null,
    y: typeof rawY === 'number' && Number.isFinite(rawY) ? rawY : null,
  };
}

export function findDomElementByIdOrSelector(selector: string): HTMLElement | null {
  'background only';
  try {
    if (typeof document === 'undefined') {
      return null;
    }
    if (typeof document.querySelector === 'function') {
      const direct = document.querySelector(selector);
      if (direct && typeof (direct as HTMLElement).getBoundingClientRect === 'function') {
        return direct as HTMLElement;
      }
    }
    if (typeof document.querySelectorAll === 'function') {
      const lynxViews = document.querySelectorAll('lynx-view');
      for (let i = 0; i < lynxViews.length; i += 1) {
        const sr = (lynxViews[i] as HTMLElement & { shadowRoot?: ShadowRoot | null }).shadowRoot;
        if (sr && typeof sr.querySelector === 'function') {
          const inner = sr.querySelector(selector);
          if (inner && typeof (inner as HTMLElement).getBoundingClientRect === 'function') {
            return inner as HTMLElement;
          }
        }
      }
    }
  } catch {
    // Ignore when DOM is unavailable (e.g. Lynx Web Worker background thread)
  }
  return null;
}

export function extractTouchY(event: SheetTouchEventLike): number | null {
  'background only';
  const firstTouch = event.touches?.[0] ?? event.changedTouches?.[0];
  const candidate = firstTouch?.clientY ?? firstTouch?.pageY ?? firstTouch?.y ?? event.detail?.y;
  return typeof candidate === 'number' && Number.isFinite(candidate) ? candidate : null;
}

export function useSheetSwipeDismiss(onDismiss: () => void) {
  const startYRef = useRef<number | null>(null);
  const lastYRef = useRef<number | null>(null);

  const onTouchStart = useCallback((event: SheetTouchEventLike) => {
    'background only';
    const y = extractTouchY(event);
    startYRef.current = y;
    lastYRef.current = y;
  }, []);

  const onTouchMove = useCallback((event: SheetTouchEventLike) => {
    'background only';
    const y = extractTouchY(event);
    if (y !== null) {
      lastYRef.current = y;
    }
  }, []);

  const onTouchEnd = useCallback(
    (event: SheetTouchEventLike) => {
      'background only';
      const endY = extractTouchY(event) ?? lastYRef.current;
      const startY = startYRef.current;
      startYRef.current = null;
      lastYRef.current = null;
      if (startY !== null && endY !== null && endY - startY > SHEET_SWIPE_DISMISS_THRESHOLD_PX) {
        onDismiss();
      }
    },
    [onDismiss],
  );

  return { onTouchStart, onTouchMove, onTouchEnd };
}

export function buildReplyPreviewFromMessage(
  msg: IChatMessage,
  conv: IChatConversation | null | undefined,
): IChatReplyPreview {
  'background only';
  const matchedMember =
    conv && msg.sender.id ? conv.members.find((m) => m.id === msg.sender.id) : undefined;
  const memberNick =
    conv?.kind === 'group' && typeof matchedMember?.nickname === 'string'
      ? matchedMember.nickname.trim()
      : '';
  const sender: IChatUserDirectory = {
    id: msg.sender.id,
    username: matchedMember?.username || msg.sender.username,
    fullName: matchedMember?.fullName || msg.sender.fullName,
    avatarUrl: matchedMember?.avatarUrl || msg.sender.avatarUrl,
    ...(memberNick
      ? { nickname: memberNick }
      : typeof msg.sender.nickname === 'string' && msg.sender.nickname.trim().length > 0
        ? { nickname: msg.sender.nickname.trim() }
        : {}),
  };
  const attachments = msg.attachments ?? [];
  const firstAtt = attachments[0];
  const firstAttachment: IChatReplyAttachmentPreview | null = firstAtt
    ? {
        id: firstAtt.id,
        fileName: firstAtt.fileName,
        mimeType: firstAtt.mimeType,
        kind: firstAtt.kind,
        downloadUrl: firstAtt.downloadUrl,
      }
    : null;
  return {
    id: msg.id,
    sender,
    content: msg.content,
    createdAt: msg.createdAt,
    ...(msg.sticker ? { sticker: msg.sticker } : {}),
    ...(msg.sharedPost?.title ? { sharedPostTitle: msg.sharedPost.title } : {}),
    ...(attachments.length > 0 ? { attachmentCount: attachments.length } : {}),
    ...(firstAttachment ? { firstAttachment } : {}),
  };
}

export function scrollMessagesToBottomImmediate(smooth = false, minScrollHeight = 0): void {
  'background only';
  const targetOffset = Math.max(999999, Math.ceil(minScrollHeight) + 10000);
  try {
    const lynxRuntime = getLynxRuntime() as SelectorQueryRuntimeLike | undefined;
    if (typeof lynxRuntime?.createSelectorQuery === 'function') {
      lynxRuntime
        .createSelectorQuery()
        .select('#chat-messages-scroll')
        .invoke({
          method: 'scrollTo',
          params: { offset: targetOffset, smooth },
        })
        .exec();
    }
  } catch {
    // Ignore when SelectorQuery is unavailable
  }
  try {
    const el = findChatScrollElement();
    if (el && typeof el.scrollHeight === 'number') {
      const clientHeight =
        typeof el.clientHeight === 'number' && el.clientHeight > 0 ? el.clientHeight : 0;
      const maxTop =
        clientHeight > 0 ? Math.max(0, el.scrollHeight - clientHeight) : el.scrollHeight;
      el.scrollTop = maxTop;
    }
  } catch {
    // Ignore when DOM scrollTop is unavailable
  }
}
