import { useCallback, useEffect, useMemo, useRef, useState } from '@lynx-js/react';

import {
  API_ENDPOINTS,
  ApiError,
  MAX_MEMBER_NICKNAME_LENGTH,
  addGroupMembers,
  createGroupChat,
  downloadFile,
  getChatMessages,
  getChatUsers,
  getEffectiveApiBaseUrl,
  getLynxRuntime,
  isChatImageAttachment,
  isChatVideoAttachment,
  normalizeChatAttachment,
  normalizeChatConversation,
  normalizeChatMessage,
  openDirectChat,
  openMediaViewer,
  pickAndUploadFile,
  resolveChatAttachmentUrl,
  resolveMediaUrl,
  sendChatMessage,
  toggleChatMessageReaction,
} from '../api/client';
import { CategoryTag } from '../components/CategoryTag';
import { LynxInput } from '../components/LynxInput';
import { NavIcon, type NavIconName } from '../components/NavIcons';
import {
  EMOJI_CATEGORIES,
  QUICK_REACTION_EMOJIS,
  getRecentEmojis,
  recordRecentEmoji,
  type EmojiCategoryId,
} from '../lib/emojiCatalog';
import {
  clampCaretSelection,
  insertTextAtCaret,
  setInputCaretMode,
  syncInputCaret,
  type CaretSelection,
} from '../lib/inputCaret';
import {
  KEYBOARD_METRICS_EVENT,
  VIEWPORT_WIDTH_RESET_THRESHOLD_PX,
  clampKeyboardTrayHeight,
  dismissSoftKeyboard,
  isEditableElementFocused,
  normalizeMeasuredKeyboardHeight,
  parseKeyboardMetricsPayload,
  persistKeyboardHeight,
  readInitialKeyboardMetrics,
  requestHostKeyboardMetrics,
  type KeyboardMetricsDetail,
} from '../lib/keyboardMetrics';
import {
  OPTIMISTIC_STICKER_ID_PREFIX,
  OPTIMISTIC_TEXT_ID_PREFIX,
  STICKER_COOLDOWN_MS,
  getCachedStickerPacks,
  getRecentStickerKeys,
  getStickerLocalizedLabel,
  isOptimisticChatMessageId,
  isOptimisticStickerMessageId,
  loadChatStickerPacks,
  localizeStickerPreview,
  recordRecentSticker,
  resolveRecentStickers,
} from '../lib/chatStickers';
import { useApp } from '../store/AppContext';
import { useOptionalCall } from '../store/CallContext';
import { useOptionalChatBubble } from '../store/ChatBubbleContext';
import type {
  IChatAttachment,
  IChatConversation,
  IChatMessage,
  IChatParticipant,
  IChatReactionSummary,
  IChatReplyAttachmentPreview,
  IChatReplyPreview,
  IChatSticker,
  IChatStickerPack,
  IChatUserDirectory,
  IChatUserPresence,
  ISharedPostPreview,
  LanguageCode,
  MediaViewerItem,
  PresenceClientKind,
} from '../types/models';
import {
  formatLastSeenLabel,
  formatRelativeTime,
  getAuthorInitials,
  type TranslateFn,
} from '../utils/time';
import './ChatScreen.scss';

export interface ChatScreenProps {
  initialConversationId?: string;
}

type ConversationFilter = 'all' | 'groups' | 'unread';

export const MAX_GROUP_MEMBERS = 50;
export const CHAT_BOTTOM_THRESHOLD_PX = 72;
const USER_PICKER_DEBOUNCE_MS = 200;
const SHEET_SWIPE_DISMISS_THRESHOLD_PX = 72;
const MEMBER_FEEDBACK_DURATION_MS = 4000;
const MESSAGE_BURST_WINDOW_MS = 5 * 60 * 1000;
const SHRINK_GUARD_WINDOW_MS = 450;
const KEYBOARD_REPIN_DELAYS_MS = [120, 280] as const;
const LONG_PRESS_DURATION_MS = 380;
const LONG_PRESS_MOVE_CANCEL_PX = 10;
const LONG_PRESS_TAP_SUPPRESS_MS = 550;
const LONG_PRESS_TOUCH_MOUSE_GUARD_MS = 700;
const SWIPE_QUOTE_LOCK_MIN_PX = 10;
const SWIPE_QUOTE_RATIO = 1.35;
const SWIPE_QUOTE_TRIGGER_PX = 52;
const SWIPE_QUOTE_MAX_OFFSET_PX = 68;
const QUOTED_HIGHLIGHT_DURATION_MS = 1800;
const TOP_FLIP_THRESHOLD_PX = 140;
const PUBLIC_WEB_ORIGIN = 'https://codeandcafe.com';

function parseMessageTimestampMs(iso: string | undefined): number | null {
  if (!iso) {
    return null;
  }
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

const MAX_CHAT_ATTACHMENT_BYTES = 52_428_800;

function formatFileSize(bytes: number): string {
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

function getFileExtensionLabel(fileName: string, mimeType: string): string {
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

function applyOptimisticReactionToggle(
  prev: IChatReactionSummary[],
  emoji: string,
  userId: string | null,
): IChatReactionSummary[] {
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

function areMessagesInSameBurst(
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

interface SelectorQueryInvokeArgs {
  method: string;
  params?: Record<string, unknown>;
  success?: (res: unknown) => void;
  fail?: (err: unknown) => void;
}

interface SelectorQueryRuntimeLike {
  createSelectorQuery?: () => {
    select: (selector: string) => {
      invoke: (args: SelectorQueryInvokeArgs) => {
        exec: () => void;
      };
    };
  };
}

interface GlobalEventEmitterLike {
  addListener?: (eventName: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (eventName: string, listener: (...args: unknown[]) => void) => void;
}

interface ScrollContainerElementLike {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  addEventListener?: (type: string, listener: EventListener) => void;
  removeEventListener?: (type: string, listener: EventListener) => void;
}

interface ScrollMetricsLike {
  scrollTop?: number;
  scrollHeight?: number;
  clientHeight?: number;
}

interface ChatScrollEventLike {
  detail?: {
    scrollTop?: number;
    scrollHeight?: number;
    clientHeight?: number;
    height?: number;
    deltaY?: number;
  };
  target?: unknown;
  currentTarget?: unknown;
}

interface ImeInsetsPayload {
  imeBottom: number;
  imeVisible: boolean;
  viewportHeight?: number;
  previousViewportHeight?: number;
  shrunk?: boolean;
}

interface ChatViewportWindowLike {
  innerHeight?: number;
  __cncImeInsets?: (imeBottomDp: number, imeVisible: boolean) => void;
  addEventListener?: (event: string, listener: () => void) => void;
  removeEventListener?: (event: string, listener: () => void) => void;
  visualViewport?: {
    height?: number;
    addEventListener?: (event: string, listener: () => void) => void;
    removeEventListener?: (event: string, listener: () => void) => void;
  };
}

function getChatGlobalEventEmitter(): GlobalEventEmitterLike | null {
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

function extractImeInsetsPayload(raw: unknown): ImeInsetsPayload | null {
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

function isScrollableElementLike(node: unknown): node is ScrollContainerElementLike {
  return (
    Boolean(node) &&
    typeof node === 'object' &&
    typeof (node as ScrollContainerElementLike).scrollHeight === 'number' &&
    typeof (node as ScrollContainerElementLike).scrollTop === 'number'
  );
}

function findChatScrollElement(): ScrollContainerElementLike | null {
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

interface TouchPointLike {
  clientX?: number;
  clientY?: number;
  pageX?: number;
  pageY?: number;
  x?: number;
  y?: number;
}

interface SheetTouchEventLike {
  touches?: TouchPointLike[];
  changedTouches?: TouchPointLike[];
  detail?: { x?: number; y?: number };
}

interface MessagePressEventLike extends SheetTouchEventLike {
  button?: number;
  buttons?: number;
  clientX?: number;
  clientY?: number;
  pageX?: number;
  pageY?: number;
  x?: number;
  y?: number;
}

function extractPressPoint(event?: MessagePressEventLike): { x: number | null; y: number | null } {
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

function findDomElementByIdOrSelector(selector: string): HTMLElement | null {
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

function resolveUserPresence(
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

function extractTouchY(event: SheetTouchEventLike): number | null {
  const firstTouch = event.touches?.[0] ?? event.changedTouches?.[0];
  const candidate = firstTouch?.clientY ?? firstTouch?.pageY ?? firstTouch?.y ?? event.detail?.y;
  return typeof candidate === 'number' && Number.isFinite(candidate) ? candidate : null;
}

function useSheetSwipeDismiss(onDismiss: () => void) {
  const startYRef = useRef<number | null>(null);
  const lastYRef = useRef<number | null>(null);

  const onTouchStart = useCallback((event: SheetTouchEventLike) => {
    const y = extractTouchY(event);
    startYRef.current = y;
    lastYRef.current = y;
  }, []);

  const onTouchMove = useCallback((event: SheetTouchEventLike) => {
    const y = extractTouchY(event);
    if (y !== null) {
      lastYRef.current = y;
    }
  }, []);

  const onTouchEnd = useCallback(
    (event: SheetTouchEventLike) => {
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

function resolveConversationDisplay(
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

function resolveGroupMemberDisplayName(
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

function buildReplyPreviewFromMessage(
  msg: IChatMessage,
  conv: IChatConversation | null | undefined,
): IChatReplyPreview {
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

interface ReplyPreviewDisplaySummary {
  snippet: string;
  iconName: NavIconName | null;
  thumbUrl: string;
}

function resolveReplyPreviewSummary(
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

function scrollMessagesToBottomImmediate(smooth = false, minScrollHeight = 0): void {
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

export function ChatScreen({ initialConversationId }: ChatScreenProps) {
  const {
    t,
    locale,
    theme,
    auth,
    navigateAuth,
    openPost,
    openExternalUrl,
    registerBackHandler,
    safeAreaTop,
    setChatThreadActive,
    isBubbleMode,
    chatNavigationNonce,
    clearChatRouteConversation,
    setActiveChatConversationId,
    chatConversations,
    chatConnected,
    chatLoading,
    chatListError,
    chatMessagesByConversation,
    presenceByUserId,
    refreshChatConversations,
    upsertChatConversation,
    appendChatMessage,
    replaceOptimisticChatMessage,
    removeChatMessage,
    updateChatMessageReactions,
    setConversationMessages,
    markChatRead,
    uploadGroupAvatar,
    removeGroupAvatar,
    updateGroupMemberNickname,
  } = useApp();
  const chatBubble = useOptionalChatBubble();
  const callCtx = useOptionalCall();

  const primaryIconColor = 'var(--color-01)';
  const mutedIconColor = 'var(--ink-muted)';
  const selectedPillIconColor = theme === 'dark' ? '#111318' : '#ffffff';

  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(
    initialConversationId ?? null,
  );
  const [filter, setFilter] = useState<ConversationFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchUsers, setSearchUsers] = useState<IChatUserDirectory[]>([]);
  const [searchingUsers, setSearchingUsers] = useState<boolean>(false);
  const [listError, setListError] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  // Floating New Group sheet state
  const [newGroupOpen, setNewGroupOpen] = useState<boolean>(false);
  const [newGroupMemberSearch, setNewGroupMemberSearch] = useState<string>('');
  const [directoryUsers, setDirectoryUsers] = useState<IChatUserDirectory[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState<boolean>(false);
  const [newGroupTitle, setNewGroupTitle] = useState<string>('');
  const [newGroupSelectedUsers, setNewGroupSelectedUsers] = useState<IChatUserDirectory[]>([]);
  const [newGroupSubmitting, setNewGroupSubmitting] = useState<boolean>(false);
  const [newGroupError, setNewGroupError] = useState<string | null>(null);

  // Active thread state
  const [messagesLoading, setMessagesLoading] = useState<boolean>(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [messagesReloadTick, setMessagesReloadTick] = useState<number>(0);
  const [messageDraft, setMessageDraft] = useState<string>('');
  const [sendingByConversation, setSendingByConversation] = useState<Record<string, boolean>>({});
  const [sendError, setSendError] = useState<string | null>(null);
  const [uploadingByConversation, setUploadingByConversation] = useState<Record<string, boolean>>(
    {},
  );
  const [attachmentError, setAttachmentError] = useState<string | null>(null);

  // Inline Emoji & Capybara Sticker tray + message reactions state
  const [emojiPickerOpen, setEmojiPickerOpen] = useState<boolean>(false);
  const [pickerTab, setPickerTab] = useState<'emoji' | 'sticker'>('emoji');
  const [emojiCategory, setEmojiCategory] = useState<EmojiCategoryId>('smileys');
  const [recentEmojis, setRecentEmojis] = useState<string[]>(() => getRecentEmojis());
  const [stickerPacks, setStickerPacks] = useState<IChatStickerPack[]>(() =>
    getCachedStickerPacks(),
  );
  const [activeStickerPackId, setActiveStickerPackId] = useState<string>('capybara');
  const [recentStickerKeys, setRecentStickerKeys] = useState<string[]>(() =>
    getRecentStickerKeys(),
  );
  const [stickerCooldownRemainingMs, setStickerCooldownRemainingMs] = useState<number>(0);
  const [stickerFeedback, setStickerFeedback] = useState<string | null>(null);
  const [quickReactMessageId, setQuickReactMessageId] = useState<string | null>(null);
  const [quickReactPlacement, setQuickReactPlacement] = useState<'top' | 'bottom'>('top');
  const [reactionPickerMessageId, setReactionPickerMessageId] = useState<string | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState<boolean>(false);

  // Teams-style message quote (reply-to), swipe-right gesture, and compact collapsible composer state
  const [replyingTo, setReplyingTo] = useState<IChatReplyPreview | null>(null);
  const [composerFocused, setComposerFocused] = useState<boolean>(false);
  const [composerActionsCollapsed, setComposerActionsCollapsed] = useState<boolean>(false);
  const [composerSelection, setComposerSelection] = useState<CaretSelection | null>(null);
  const [composerSelectionVersion, setComposerSelectionVersion] = useState<number>(0);
  const [activeSwipe, setActiveSwipe] = useState<{
    msgId: string;
    offsetX: number;
    ready: boolean;
  } | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);

  const initialKeyboardMetricsRef = useRef<KeyboardMetricsDetail | null>(null);
  if (initialKeyboardMetricsRef.current === null) {
    initialKeyboardMetricsRef.current = readInitialKeyboardMetrics();
  }
  const [measuredKeyboardHeightDp, setMeasuredKeyboardHeightDp] = useState<number>(
    () => initialKeyboardMetricsRef.current?.heightDp ?? 0,
  );
  const [threadViewportHeightPx, setThreadViewportHeightPx] = useState<number>(() => {
    try {
      if (typeof window !== 'undefined') {
        const candidate = window.innerHeight || window.visualViewport?.height || 0;
        if (Number.isFinite(candidate) && candidate > 0) {
          return Math.round(candidate);
        }
      }
    } catch {
      // Ignore in worker-only runtimes
    }
    return 0;
  });
  const maxThreadViewportHeightRef = useRef<number>(threadViewportHeightPx);
  const lastThreadWidthRef = useRef<number>(
    (() => {
      try {
        if (typeof window !== 'undefined') {
          const w = window.visualViewport?.width || window.innerWidth || 0;
          if (Number.isFinite(w) && w > 0) {
            return Math.round(w);
          }
        }
      } catch {
        // Ignore in worker-only runtimes
      }
      return 0;
    })(),
  );
  const imeVisibleRef = useRef<boolean>(Boolean(initialKeyboardMetricsRef.current?.visible));
  const emojiPickerOpenRef = useRef<boolean>(emojiPickerOpen);
  emojiPickerOpenRef.current = emojiPickerOpen;
  const reactionPickerMessageIdRef = useRef<string | null>(reactionPickerMessageId);
  reactionPickerMessageIdRef.current = reactionPickerMessageId;

  const sendingRef = useRef<Set<string>>(new Set());
  const uploadingRef = useRef<Set<string>>(new Set());
  const reactionInFlightRef = useRef<Set<string>>(new Set());
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressOriginRef = useRef<{
    msgId: string;
    x: number | null;
    y: number | null;
    source: 'touch' | 'mouse';
  } | null>(null);
  const lastTouchStartAtRef = useRef<number>(0);
  const longPressCancelledRef = useRef<boolean>(false);
  const longPressCancelledAtRef = useRef<number>(0);
  const longPressCancelledMsgIdRef = useRef<string | null>(null);
  const suppressTapUntilRef = useRef<number>(0);
  const suppressTapMsgIdRef = useRef<string | null>(null);
  const quickReactMessageIdRef = useRef<string | null>(quickReactMessageId);
  quickReactMessageIdRef.current = quickReactMessageId;
  const replyingToRef = useRef<IChatReplyPreview | null>(replyingTo);
  replyingToRef.current = replyingTo;
  const swipeStateRef = useRef<{
    msgId: string;
    startX: number;
    startY: number;
    axis: 'pending' | 'horizontal' | 'vertical';
    offsetX: number;
    hapticFired: boolean;
  } | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeMessagesRef = useRef<IChatMessage[]>([]);
  const activeConversationRef = useRef<IChatConversation | null>(null);
  const optimisticStickerSeqRef = useRef<number>(0);
  const optimisticTextSeqRef = useRef<number>(0);
  const stickerCooldownUntilRef = useRef<number>(0);
  const stickerCooldownIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stickerFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectedConversationIdRef = useRef<string | null>(selectedConversationId);
  selectedConversationIdRef.current = selectedConversationId;
  const messageDraftRef = useRef<string>(messageDraft);
  messageDraftRef.current = messageDraft;
  const composerSelectionRef = useRef<CaretSelection>({ start: 0, end: 0 });
  const composerSelectionKnownRef = useRef<boolean>(false);
  const sendingMessage = Boolean(
    selectedConversationId && sendingByConversation[selectedConversationId],
  );
  const uploadingAttachment = Boolean(
    selectedConversationId && uploadingByConversation[selectedConversationId],
  );

  const getEffectiveComposerSelection = useCallback((draft: string): CaretSelection => {
    if (!composerSelectionKnownRef.current) {
      return { start: draft.length, end: draft.length };
    }
    return clampCaretSelection(composerSelectionRef.current, draft.length);
  }, []);

  const handleComposerSelectionChange = useCallback((nextSelection: CaretSelection) => {
    const clamped = clampCaretSelection(nextSelection, messageDraftRef.current.length);
    composerSelectionRef.current = clamped;
    composerSelectionKnownRef.current = true;
  }, []);

  const resetComposerSelection = useCallback((syncOpenTray = false) => {
    const zero: CaretSelection = { start: 0, end: 0 };
    composerSelectionRef.current = zero;
    composerSelectionKnownRef.current = false;
    setComposerSelection(syncOpenTray ? zero : null);
    if (syncOpenTray) {
      setComposerSelectionVersion((v) => v + 1);
      syncInputCaret({
        selector: '#chat-message-input',
        value: '',
        selectionStart: 0,
        selectionEnd: 0,
        inputMode: 'none',
        keepFocus: true,
        scrollToCaret: true,
      });
    }
  }, []);

  const handleDraftChange = useCallback((next: string) => {
    messageDraftRef.current = next;
    setMessageDraft(next);
  }, []);

  const handleComposerInputChange = useCallback(
    (next: string) => {
      handleDraftChange(next);
      if (next.length > 0) {
        setComposerActionsCollapsed(true);
      }
    },
    [handleDraftChange],
  );

  const handleExpandComposerActions = useCallback(() => {
    setComposerActionsCollapsed(false);
  }, []);

  const handleStartQuoteMessage = useCallback((msg: IChatMessage) => {
    if (!msg.id || isOptimisticChatMessageId(msg.id)) {
      return;
    }
    const preview = buildReplyPreviewFromMessage(msg, activeConversationRef.current);
    replyingToRef.current = preview;
    setReplyingTo(preview);
    setQuickReactMessageId(null);
    setSendError(null);
  }, []);

  const handleCancelQuote = useCallback(() => {
    replyingToRef.current = null;
    setReplyingTo(null);
  }, []);

  const clearSwipeGesture = useCallback(() => {
    swipeStateRef.current = null;
    setActiveSwipe((prev) => (prev === null ? null : null));
  }, []);

  const startMessageSwipe = useCallback((msgId: string, event?: MessagePressEventLike) => {
    if (!msgId || isOptimisticChatMessageId(msgId) || quickReactMessageIdRef.current === msgId) {
      return;
    }
    const point = extractPressPoint(event);
    if (point.x === null || point.y === null) {
      return;
    }
    swipeStateRef.current = {
      msgId,
      startX: point.x,
      startY: point.y,
      axis: 'pending',
      offsetX: 0,
      hapticFired: false,
    };
  }, []);

  const moveActiveSwipe = useCallback(
    (event?: MessagePressEventLike, expectedMsgId?: string) => {
      const state = swipeStateRef.current;
      if (!state) {
        return;
      }
      if (expectedMsgId && state.msgId !== expectedMsgId) {
        return;
      }
      if (state.axis === 'vertical') {
        return;
      }
      const point = extractPressPoint(event);
      if (point.x === null || point.y === null) {
        return;
      }
      const dx = point.x - state.startX;
      const dy = point.y - state.startY;

      if (state.axis === 'pending') {
        if (Math.abs(dy) > SWIPE_QUOTE_LOCK_MIN_PX && Math.abs(dy) >= Math.abs(dx)) {
          state.axis = 'vertical';
          return;
        }
        if (dx < -SWIPE_QUOTE_LOCK_MIN_PX) {
          state.axis = 'vertical';
          return;
        }
        if (dx > SWIPE_QUOTE_LOCK_MIN_PX && dx > Math.abs(dy) * SWIPE_QUOTE_RATIO) {
          state.axis = 'horizontal';
          if (longPressTimerRef.current !== null) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
          }
          longPressOriginRef.current = null;
          longPressCancelledRef.current = true;
          longPressCancelledMsgIdRef.current = state.msgId;
          longPressCancelledAtRef.current = Date.now();
        } else {
          return;
        }
      }

      const rawDx = Math.max(0, dx);
      const damped =
        rawDx <= 56
          ? rawDx
          : Math.min(SWIPE_QUOTE_MAX_OFFSET_PX, 56 + (rawDx - 56) * 0.25);
      state.offsetX = damped;
      const ready = damped >= SWIPE_QUOTE_TRIGGER_PX;
      if (ready && !state.hapticFired) {
        state.hapticFired = true;
        try {
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate(12);
          }
        } catch {
          // Ignore vibrate failures in unsupported runtimes
        }
      }
      const rounded = Math.round(damped);
      setActiveSwipe((prev) =>
        prev && prev.msgId === state.msgId && prev.offsetX === rounded && prev.ready === ready
          ? prev
          : { msgId: state.msgId, offsetX: rounded, ready },
      );
    },
    [],
  );

  const endActiveSwipe = useCallback(
    (cancelled: boolean, expectedMsgId?: string) => {
      const state = swipeStateRef.current;
      if (!state) {
        return;
      }
      if (expectedMsgId && state.msgId !== expectedMsgId) {
        return;
      }
      swipeStateRef.current = null;
      setActiveSwipe(null);
      if (state.axis === 'horizontal') {
        longPressCancelledRef.current = false;
        longPressCancelledMsgIdRef.current = null;
        longPressCancelledAtRef.current = 0;
      }
      if (!cancelled && state.axis === 'horizontal' && state.offsetX >= SWIPE_QUOTE_TRIGGER_PX) {
        const matched = activeMessagesRef.current.find((item) => item.id === state.msgId);
        if (matched) {
          suppressTapUntilRef.current = Date.now() + 300;
          suppressTapMsgIdRef.current = matched.id;
          handleStartQuoteMessage(matched);
        }
      }
    },
    [handleStartQuoteMessage],
  );

  const handleJumpToQuotedMessage = useCallback(
    (targetMessageId: string) => {
      const cleanId = targetMessageId.trim();
      if (!cleanId) {
        return;
      }
      const existsInThread = activeMessagesRef.current.some((item) => item.id === cleanId);
      if (!existsInThread) {
        return;
      }

      if (highlightTimerRef.current !== null) {
        clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = null;
      }
      setHighlightedMessageId(cleanId);
      highlightTimerRef.current = setTimeout(() => {
        highlightTimerRef.current = null;
        setHighlightedMessageId((prev) => (prev === cleanId ? null : prev));
      }, QUOTED_HIGHLIGHT_DURATION_MS);

      try {
        const targetEl = findDomElementByIdOrSelector(`#chat-msg-${cleanId}`);
        if (targetEl) {
          if (typeof targetEl.scrollIntoView === 'function') {
            targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          } else {
            const scrollEl = findChatScrollElement();
            if (scrollEl) {
              const targetRect = targetEl.getBoundingClientRect();
              const scrollDomEl = scrollEl as unknown as HTMLElement;
              if (typeof scrollDomEl.getBoundingClientRect === 'function') {
                const containerRect = scrollDomEl.getBoundingClientRect();
                const delta =
                  targetRect.top -
                  containerRect.top -
                  Math.max(0, (scrollEl.clientHeight - targetRect.height) / 2);
                scrollEl.scrollTop = Math.max(0, scrollEl.scrollTop + delta);
              }
            }
          }
        }
      } catch {
        // Ignore DOM scroll errors in worker-only runtimes
      }

      try {
        const lynxRuntime = getLynxRuntime() as SelectorQueryRuntimeLike | undefined;
        if (typeof lynxRuntime?.createSelectorQuery === 'function') {
          lynxRuntime
            .createSelectorQuery()
            .select(`#chat-msg-${cleanId}`)
            .invoke({
              method: 'scrollIntoView',
              params: {
                scrollIntoViewOptions: {
                  behavior: 'smooth',
                  block: 'center',
                },
              },
            })
            .exec();
        }
      } catch {
        // Ignore when SelectorQuery is unavailable
      }
    },
    [],
  );

  // Unified Floating Chat Info & Members sheet + embedded Add Members picker
  const [chatInfoOpen, setChatInfoOpen] = useState<boolean>(false);
  const [addMembersOpen, setAddMembersOpen] = useState<boolean>(false);
  const [addMemberSearch, setAddMemberSearch] = useState<string>('');
  const [selectedAddUsers, setSelectedAddUsers] = useState<IChatUserDirectory[]>([]);
  const [addingMembers, setAddingMembers] = useState<boolean>(false);
  const [addMembersError, setAddMembersError] = useState<string | null>(null);
  const [memberFeedback, setMemberFeedback] = useState<string | null>(null);
  const [bubbleFeedback, setBubbleFeedback] = useState<string | null>(null);
  const [groupAvatarUploading, setGroupAvatarUploading] = useState<boolean>(false);
  const [groupAvatarRemoving, setGroupAvatarRemoving] = useState<boolean>(false);
  const [groupAvatarError, setGroupAvatarError] = useState<string | null>(null);
  const [editingNicknameMemberId, setEditingNicknameMemberId] = useState<string | null>(null);
  const [nicknameDraft, setNicknameDraft] = useState<string>('');
  const [nicknameSaving, setNicknameSaving] = useState<boolean>(false);
  const [nicknameError, setNicknameError] = useState<string | null>(null);

  const lastMarkedReadKeyRef = useRef<string>('');
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repinRafRef = useRef<number | null>(null);
  const repinTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bubbleFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Track whether user is pinned at the latest message without falling into the
  // viewport-shrink race condition when Android IME shrinks clientHeight.
  const isAtBottomRef = useRef<boolean>(true);
  const lastClientHeightRef = useRef<number>(0);
  const preShrinkClientHeightRef = useRef<number>(0);
  const lastScrollHeightRef = useRef<number>(0);
  const lastScrollTopRef = useRef<number>(0);
  const shrinkGuardUntilRef = useRef<number>(0);
  const lastScrolledConversationIdRef = useRef<string | null>(null);
  const lastRenderedMessageIdRef = useRef<string | null>(null);

  const clearScheduledRepins = useCallback(() => {
    if (scrollTimerRef.current !== null) {
      clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = null;
    }
    if (repinRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(repinRafRef.current);
      repinRafRef.current = null;
    }
    for (const timer of repinTimersRef.current) {
      clearTimeout(timer);
    }
    repinTimersRef.current = [];
  }, []);

  const performImmediatePinToBottom = useCallback((smooth = false) => {
    scrollMessagesToBottomImmediate(smooth, lastScrollHeightRef.current);
    const el = findChatScrollElement();
    if (el && typeof el.scrollHeight === 'number') {
      if (el.scrollHeight > 0) {
        lastScrollHeightRef.current = el.scrollHeight;
      }
      if (typeof el.clientHeight === 'number' && el.clientHeight > 0) {
        lastClientHeightRef.current = el.clientHeight;
      }
      lastScrollTopRef.current = Math.max(0, el.scrollTop);
    } else if (lastScrollHeightRef.current > 0 && lastClientHeightRef.current > 0) {
      lastScrollTopRef.current = Math.max(
        0,
        lastScrollHeightRef.current - lastClientHeightRef.current,
      );
    }
  }, []);

  const scheduleKeyboardPinToBottom = useCallback(() => {
    if (!isAtBottomRef.current) {
      return;
    }
    clearScheduledRepins();
    shrinkGuardUntilRef.current = Math.max(
      shrinkGuardUntilRef.current,
      Date.now() + SHRINK_GUARD_WINDOW_MS,
    );

    performImmediatePinToBottom(false);

    if (typeof requestAnimationFrame === 'function') {
      repinRafRef.current = requestAnimationFrame(() => {
        repinRafRef.current = null;
        if (isAtBottomRef.current) {
          performImmediatePinToBottom(false);
        }
      });
    }

    for (const delay of KEYBOARD_REPIN_DELAYS_MS) {
      const timer = setTimeout(() => {
        repinTimersRef.current = repinTimersRef.current.filter((t) => t !== timer);
        if (isAtBottomRef.current) {
          performImmediatePinToBottom(false);
        }
      }, delay);
      repinTimersRef.current.push(timer);
    }
  }, [clearScheduledRepins, performImmediatePinToBottom]);

  const scrollMessagesToBottom = useCallback(
    (options?: { force?: boolean; immediate?: boolean; smooth?: boolean }) => {
      const force = options?.force ?? false;
      const immediate = options?.immediate ?? false;
      const smooth = options?.smooth ?? false;
      if (force) {
        isAtBottomRef.current = true;
      }
      if (!isAtBottomRef.current) {
        return;
      }
      if (scrollTimerRef.current !== null) {
        clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
      if (immediate) {
        performImmediatePinToBottom(smooth);
        return;
      }
      scrollTimerRef.current = setTimeout(() => {
        scrollTimerRef.current = null;
        if (isAtBottomRef.current) {
          performImmediatePinToBottom(smooth);
        }
      }, 60);
    },
    [performImmediatePinToBottom],
  );

  const measureScrollContainerHeight = useCallback(() => {
    const domEl = findChatScrollElement();
    if (domEl && typeof domEl.clientHeight === 'number' && domEl.clientHeight > 0) {
      if (lastClientHeightRef.current <= 0) {
        lastClientHeightRef.current = domEl.clientHeight;
      }
      if (typeof domEl.scrollHeight === 'number' && domEl.scrollHeight > 0) {
        lastScrollHeightRef.current = domEl.scrollHeight;
      }
      if (typeof domEl.scrollTop === 'number' && domEl.scrollTop >= 0) {
        lastScrollTopRef.current = domEl.scrollTop;
      }
      return;
    }
    try {
      const lynxRuntime = getLynxRuntime() as SelectorQueryRuntimeLike | undefined;
      if (typeof lynxRuntime?.createSelectorQuery === 'function') {
        lynxRuntime
          .createSelectorQuery()
          .select('#chat-messages-scroll')
          .invoke({
            method: 'boundingClientRect',
            params: {},
            success: (res: unknown) => {
              const rect = res as { height?: unknown } | null | undefined;
              if (
                typeof rect?.height === 'number' &&
                Number.isFinite(rect.height) &&
                rect.height > 0 &&
                lastClientHeightRef.current <= 0
              ) {
                lastClientHeightRef.current = rect.height;
              }
            },
          })
          .exec();
      }
    } catch {
      // Ignore when SelectorQuery is unavailable
    }
  }, []);

  const handleViewportHeightChange = useCallback(
    (nextHeight: number) => {
      if (!Number.isFinite(nextHeight) || nextHeight <= 0) {
        return;
      }
      const prevHeight = lastClientHeightRef.current;
      if (prevHeight <= 0) {
        lastClientHeightRef.current = nextHeight;
        return;
      }
      if (nextHeight < prevHeight - 1) {
        preShrinkClientHeightRef.current = Math.max(preShrinkClientHeightRef.current, prevHeight);
        lastClientHeightRef.current = nextHeight;
        shrinkGuardUntilRef.current = Date.now() + SHRINK_GUARD_WINDOW_MS;
        if (isAtBottomRef.current) {
          scheduleKeyboardPinToBottom();
        }
        return;
      }
      if (nextHeight > prevHeight + 1) {
        lastClientHeightRef.current = nextHeight;
        preShrinkClientHeightRef.current = 0;
        shrinkGuardUntilRef.current = 0;
        const domEl = findChatScrollElement();
        const scrollHeight =
          domEl && typeof domEl.scrollHeight === 'number' && domEl.scrollHeight > 0
            ? domEl.scrollHeight
            : lastScrollHeightRef.current;
        const scrollTop =
          domEl && typeof domEl.scrollTop === 'number' && Number.isFinite(domEl.scrollTop)
            ? Math.max(0, domEl.scrollTop)
            : lastScrollTopRef.current;
        if (scrollHeight > 0 && scrollHeight - scrollTop - nextHeight <= CHAT_BOTTOM_THRESHOLD_PX) {
          isAtBottomRef.current = true;
        }
      }
    },
    [scheduleKeyboardPinToBottom],
  );

  const handleThreadLayoutChange = useCallback(
    (event: { detail?: { height?: number; width?: number } }) => {
      const nextHeight = event?.detail?.height;
      const nextWidth = event?.detail?.width;
      if (typeof nextHeight === 'number' && Number.isFinite(nextHeight) && nextHeight > 0) {
        const roundedHeight = Math.round(nextHeight);
        const hasWidth =
          typeof nextWidth === 'number' && Number.isFinite(nextWidth) && nextWidth > 0;
        const roundedWidth = hasWidth ? Math.round(nextWidth) : 0;
        const widthChanged =
          roundedWidth > 0 &&
          lastThreadWidthRef.current > 0 &&
          Math.abs(roundedWidth - lastThreadWidthRef.current) > VIEWPORT_WIDTH_RESET_THRESHOLD_PX;

        if (widthChanged) {
          // Orientation, bubble-window, or split-screen resize: reset resting viewport baseline.
          lastThreadWidthRef.current = roundedWidth;
          maxThreadViewportHeightRef.current = roundedHeight;
          setThreadViewportHeightPx(roundedHeight);
        } else {
          if (roundedWidth > 0 && lastThreadWidthRef.current <= 0) {
            lastThreadWidthRef.current = roundedWidth;
          }
          // Same-width vertical change: only grow baseline height so an IME shrink racing ahead
          // of keyboardMetricsChanged never clobbers the full viewport height.
          if (roundedHeight > maxThreadViewportHeightRef.current) {
            maxThreadViewportHeightRef.current = roundedHeight;
            setThreadViewportHeightPx(roundedHeight);
          }
        }
        handleViewportHeightChange(nextHeight);
      }
    },
    [handleViewportHeightChange],
  );

  const clearLongPressTimer = useCallback((markCancelled = false) => {
    const cancelledId = longPressOriginRef.current?.msgId ?? null;
    if (longPressTimerRef.current !== null) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
    if (markCancelled) {
      longPressCancelledRef.current = true;
      longPressCancelledMsgIdRef.current = cancelledId;
      longPressCancelledAtRef.current = Date.now();
    }
  }, []);

  const resolveQuickReactPlacement = useCallback(
    (msgId: string, pointerY: number | null, msgIndex?: number): 'top' | 'bottom' => {
      const msgEl = findDomElementByIdOrSelector(`#chat-msg-${msgId}`);
      if (msgEl) {
        const msgRect = msgEl.getBoundingClientRect();
        if (msgRect.height > 0) {
          const shellEl = findDomElementByIdOrSelector('.chat-thread-shell');
          const shellRect = shellEl ? shellEl.getBoundingClientRect() : null;
          const containerTop = shellRect && shellRect.height > 0 ? shellRect.top : 0;
          const relativeTop = msgRect.top - containerTop;
          return relativeTop < TOP_FLIP_THRESHOLD_PX + safeAreaTop ? 'bottom' : 'top';
        }
      }
      if (pointerY !== null) {
        return pointerY < TOP_FLIP_THRESHOLD_PX + 15 + safeAreaTop ? 'bottom' : 'top';
      }
      if (msgIndex === 0) {
        return 'bottom';
      }
      return 'top';
    },
    [safeAreaTop],
  );

  const activateMessageQuickReact = useCallback(
    (msgId: string, pointerY: number | null, msgIndex?: number) => {
      if (!msgId || isOptimisticChatMessageId(msgId)) {
        return;
      }
      clearLongPressTimer();
      suppressTapUntilRef.current = Date.now() + LONG_PRESS_TAP_SUPPRESS_MS;
      suppressTapMsgIdRef.current = msgId;
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(15);
        }
      } catch {
        // Ignore vibrate failures in unsupported runtimes
      }
      setQuickReactPlacement(resolveQuickReactPlacement(msgId, pointerY, msgIndex));
      setQuickReactMessageId(msgId);
    },
    [clearLongPressTimer, resolveQuickReactPlacement],
  );

  const startMessageLongPress = useCallback(
    (
      msgId: string,
      source: 'touch' | 'mouse',
      event?: MessagePressEventLike,
      msgIndex?: number,
    ) => {
      if (!msgId || isOptimisticChatMessageId(msgId) || quickReactMessageIdRef.current === msgId) {
        return;
      }
      const now = Date.now();
      if (source === 'touch') {
        lastTouchStartAtRef.current = now;
      } else {
        if (now - lastTouchStartAtRef.current < LONG_PRESS_TOUCH_MOUSE_GUARD_MS) {
          return;
        }
        if (typeof event?.button === 'number' && event.button !== 0) {
          return;
        }
      }
      if (longPressOriginRef.current?.msgId === msgId && longPressTimerRef.current !== null) {
        return;
      }
      clearLongPressTimer(false);
      longPressCancelledRef.current = false;
      const point = extractPressPoint(event);
      longPressOriginRef.current = { msgId, x: point.x, y: point.y, source };
      longPressTimerRef.current = setTimeout(() => {
        longPressTimerRef.current = null;
        const origin = longPressOriginRef.current;
        longPressOriginRef.current = null;
        if (!longPressCancelledRef.current && origin && origin.msgId === msgId) {
          activateMessageQuickReact(msgId, origin.y, msgIndex);
        }
      }, LONG_PRESS_DURATION_MS);
    },
    [activateMessageQuickReact, clearLongPressTimer],
  );

  const moveAnyActiveLongPress = useCallback(
    (event?: MessagePressEventLike, expectedMsgId?: string) => {
      const origin = longPressOriginRef.current;
      if (!origin || longPressTimerRef.current === null) {
        return;
      }
      if (expectedMsgId && origin.msgId !== expectedMsgId) {
        return;
      }
      if (
        origin.source === 'mouse' &&
        typeof event?.buttons === 'number' &&
        event.buttons === 0
      ) {
        clearLongPressTimer(true);
        return;
      }
      const point = extractPressPoint(event);
      if (origin.x === null || origin.y === null || point.x === null || point.y === null) {
        return;
      }
      const dx = point.x - origin.x;
      const dy = point.y - origin.y;
      if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_CANCEL_PX) {
        clearLongPressTimer(true);
      }
    },
    [clearLongPressTimer],
  );

  const handleNativeLongPress = useCallback(
    (msgId: string, event: MessagePressEventLike, msgIndex: number) => {
      const sameCancelledMsg =
        !longPressCancelledMsgIdRef.current || longPressCancelledMsgIdRef.current === msgId;
      if (
        sameCancelledMsg &&
        (longPressCancelledRef.current || Date.now() - longPressCancelledAtRef.current < 600)
      ) {
        return;
      }
      activateMessageQuickReact(msgId, extractPressPoint(event).y, msgIndex);
    },
    [activateMessageQuickReact],
  );

  const shouldSuppressMessageTap = useCallback((msgId: string): boolean => {
    if (quickReactMessageIdRef.current === msgId) {
      return true;
    }
    return (
      Date.now() <= suppressTapUntilRef.current && suppressTapMsgIdRef.current === msgId
    );
  }, []);

  const handleMessagesScroll = useCallback(
    (event?: ChatScrollEventLike) => {
      clearLongPressTimer(true);
      if (swipeStateRef.current && swipeStateRef.current.axis !== 'horizontal') {
        clearSwipeGesture();
      }
      const domEl = findChatScrollElement();
      const detail = event?.detail;
      const rawTarget = event?.target ?? event?.currentTarget;
      const target =
        rawTarget && typeof rawTarget === 'object' ? (rawTarget as ScrollMetricsLike) : undefined;

      const rawScrollTop =
        typeof detail?.scrollTop === 'number' && Number.isFinite(detail.scrollTop)
          ? detail.scrollTop
          : typeof target?.scrollTop === 'number' && Number.isFinite(target.scrollTop)
            ? target.scrollTop
            : domEl && typeof domEl.scrollTop === 'number' && Number.isFinite(domEl.scrollTop)
              ? domEl.scrollTop
              : null;

      const rawScrollHeight =
        typeof detail?.scrollHeight === 'number' &&
        Number.isFinite(detail.scrollHeight) &&
        detail.scrollHeight > 0
          ? detail.scrollHeight
          : typeof target?.scrollHeight === 'number' &&
              Number.isFinite(target.scrollHeight) &&
              target.scrollHeight > 0
            ? target.scrollHeight
            : domEl &&
                typeof domEl.scrollHeight === 'number' &&
                Number.isFinite(domEl.scrollHeight) &&
                domEl.scrollHeight > 0
              ? domEl.scrollHeight
              : null;

      const measuredClientHeight =
        typeof detail?.clientHeight === 'number' &&
        Number.isFinite(detail.clientHeight) &&
        detail.clientHeight > 0
          ? detail.clientHeight
          : typeof detail?.height === 'number' &&
              Number.isFinite(detail.height) &&
              detail.height > 0
            ? detail.height
            : typeof target?.clientHeight === 'number' &&
                Number.isFinite(target.clientHeight) &&
                target.clientHeight > 0
              ? target.clientHeight
              : domEl &&
                  typeof domEl.clientHeight === 'number' &&
                  Number.isFinite(domEl.clientHeight) &&
                  domEl.clientHeight > 0
                ? domEl.clientHeight
                : 0;

      if (rawScrollTop === null || rawScrollHeight === null) {
        return;
      }

      // @lynx-js/web-elements ScrollViewEvents subtracts scrollHeight/2 when scrollTop === 0.
      const scrollTop = Math.max(0, rawScrollTop);
      const scrollHeight = rawScrollHeight;
      const prevClientHeight = lastClientHeightRef.current;
      const prevScrollTop = lastScrollTopRef.current;
      const deltaY =
        typeof detail?.deltaY === 'number' && Number.isFinite(detail.deltaY)
          ? detail.deltaY
          : scrollTop - prevScrollTop;

      // Guard against the viewport-shrink race condition: if clientHeight just shrunk
      // (keyboard opened before resize handler ran), do NOT flip isAtBottomRef to false.
      if (
        prevClientHeight > 0 &&
        measuredClientHeight > 0 &&
        measuredClientHeight < prevClientHeight - 1
      ) {
        preShrinkClientHeightRef.current = Math.max(
          preShrinkClientHeightRef.current,
          prevClientHeight,
        );
        lastClientHeightRef.current = measuredClientHeight;
        lastScrollHeightRef.current = scrollHeight;
        lastScrollTopRef.current = scrollTop;
        shrinkGuardUntilRef.current = Date.now() + SHRINK_GUARD_WINDOW_MS;
        if (isAtBottomRef.current) {
          scheduleKeyboardPinToBottom();
        }
        return;
      }

      const effectiveClientHeight =
        measuredClientHeight > 0 ? measuredClientHeight : prevClientHeight;

      if (measuredClientHeight > 0) {
        lastClientHeightRef.current = measuredClientHeight;
      }
      lastScrollHeightRef.current = scrollHeight;
      lastScrollTopRef.current = scrollTop;

      if (effectiveClientHeight <= 0) {
        if (deltaY < -4 && scrollHeight > CHAT_BOTTOM_THRESHOLD_PX) {
          isAtBottomRef.current = false;
          preShrinkClientHeightRef.current = 0;
          shrinkGuardUntilRef.current = 0;
          clearScheduledRepins();
        }
        return;
      }

      const now = Date.now();
      if (now >= shrinkGuardUntilRef.current) {
        preShrinkClientHeightRef.current = 0;
      }

      const distanceFromBottom = scrollHeight - scrollTop - effectiveClientHeight;
      const userScrolledUp = scrollTop < prevScrollTop - 2 || deltaY < -2;

      // During an active keyboard shrink window, ignore stale non-upward scroll events
      // still sitting at the pre-shrink bottom while scrollTo catches up to the smaller viewport.
      if (
        isAtBottomRef.current &&
        !userScrolledUp &&
        now < shrinkGuardUntilRef.current &&
        preShrinkClientHeightRef.current > effectiveClientHeight &&
        scrollHeight - scrollTop - preShrinkClientHeightRef.current <= CHAT_BOTTOM_THRESHOLD_PX
      ) {
        return;
      }

      const nextIsAtBottom = distanceFromBottom <= CHAT_BOTTOM_THRESHOLD_PX;
      isAtBottomRef.current = nextIsAtBottom;
      if (!nextIsAtBottom) {
        preShrinkClientHeightRef.current = 0;
        shrinkGuardUntilRef.current = 0;
        clearScheduledRepins();
      }
    },
    [clearLongPressTimer, clearScheduledRepins, clearSwipeGesture, scheduleKeyboardPinToBottom],
  );

  const handleComposerInputWrapTap = useCallback(() => {
    if (!emojiPickerOpenRef.current) {
      return;
    }
    const wasComposerTray = !reactionPickerMessageIdRef.current;
    const currentDraft = messageDraftRef.current;
    const caret = getEffectiveComposerSelection(currentDraft);
    emojiPickerOpenRef.current = false;
    reactionPickerMessageIdRef.current = null;
    setEmojiPickerOpen(false);
    setReactionPickerMessageId(null);
    setComposerFocused(true);
    setComposerActionsCollapsed(true);
    if (wasComposerTray) {
      setComposerSelection(caret);
      setComposerSelectionVersion((v) => v + 1);
      setInputCaretMode({
        selector: '#chat-message-input',
        inputMode: 'text',
        keepFocus: true,
        reopenKeyboard: true,
        preserveExistingSelection: true,
        value: currentDraft,
        selectionStart: caret.start,
        selectionEnd: caret.end,
      });
    }
    if (isAtBottomRef.current) {
      scheduleKeyboardPinToBottom();
    }
  }, [getEffectiveComposerSelection, scheduleKeyboardPinToBottom]);

  const handleComposerFocus = useCallback(() => {
    setComposerFocused(true);
    setComposerActionsCollapsed(true);
    if (emojiPickerOpenRef.current) {
      // While the composer Emoji/Sticker tray is open, #chat-message-input intentionally stays
      // focused in inputMode="none" to keep the blinking caret alive. Spurious focus events
      // (e.g. Android WebView reclaiming View focus on the first tap of "Nhan dan" or tab
      // <scroll-view> swaps) must NEVER close the composer tray. Genuine input taps dismiss
      // the tray via handleComposerInputWrapTap / composerInputRestoreKeyboard.
      if (!reactionPickerMessageIdRef.current) {
        return;
      }
      emojiPickerOpenRef.current = false;
      reactionPickerMessageIdRef.current = null;
      setEmojiPickerOpen(false);
      setReactionPickerMessageId(null);
    }
    if (isAtBottomRef.current) {
      scheduleKeyboardPinToBottom();
    }
  }, [scheduleKeyboardPinToBottom]);

  const handleComposerBlur = useCallback(() => {
    if (emojiPickerOpenRef.current && !reactionPickerMessageIdRef.current) {
      setComposerFocused(true);
      setComposerActionsCollapsed(true);
      return;
    }
    setComposerFocused(false);
    if (messageDraftRef.current.trim().length === 0) {
      setComposerActionsCollapsed(false);
    }
  }, []);

  useEffect(() => {
    return () => {
      clearLongPressTimer();
      clearScheduledRepins();
      if (highlightTimerRef.current !== null) {
        clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = null;
      }
      if (feedbackTimerRef.current !== null) {
        clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
      if (bubbleFeedbackTimerRef.current !== null) {
        clearTimeout(bubbleFeedbackTimerRef.current);
        bubbleFeedbackTimerRef.current = null;
      }
      if (stickerCooldownIntervalRef.current !== null) {
        clearInterval(stickerCooldownIntervalRef.current);
        stickerCooldownIntervalRef.current = null;
      }
      if (stickerFeedbackTimerRef.current !== null) {
        clearTimeout(stickerFeedbackTimerRef.current);
        stickerFeedbackTimerRef.current = null;
      }
    };
  }, [clearLongPressTimer, clearScheduledRepins]);

  useEffect(() => {
    if (!quickReactMessageId && !replyingTo) {
      return;
    }
    try {
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        const onKeyDown = (evt: KeyboardEvent) => {
          if (evt.key === 'Escape') {
            if (quickReactMessageIdRef.current) {
              setQuickReactMessageId(null);
            } else if (replyingToRef.current) {
              replyingToRef.current = null;
              setReplyingTo(null);
            }
          }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => {
          window.removeEventListener('keydown', onKeyDown);
        };
      }
    } catch {
      // Ignore keyboard listener errors in worker-only runtimes
    }
    return undefined;
  }, [quickReactMessageId, replyingTo]);

  const showStickerFeedback = useCallback((message: string) => {
    if (stickerFeedbackTimerRef.current !== null) {
      clearTimeout(stickerFeedbackTimerRef.current);
    }
    setStickerFeedback(message);
    stickerFeedbackTimerRef.current = setTimeout(() => {
      setStickerFeedback(null);
      stickerFeedbackTimerRef.current = null;
    }, MEMBER_FEEDBACK_DURATION_MS);
  }, []);

  const startStickerCooldown = useCallback((durationMs: number) => {
    const safeMs = Math.max(200, Math.round(durationMs));
    const until = Date.now() + safeMs;
    stickerCooldownUntilRef.current = Math.max(stickerCooldownUntilRef.current, until);
    setStickerCooldownRemainingMs(Math.max(0, stickerCooldownUntilRef.current - Date.now()));
    if (stickerCooldownIntervalRef.current !== null) {
      clearInterval(stickerCooldownIntervalRef.current);
    }
    stickerCooldownIntervalRef.current = setInterval(() => {
      const remaining = Math.max(0, stickerCooldownUntilRef.current - Date.now());
      setStickerCooldownRemainingMs(remaining);
      if (remaining <= 0 && stickerCooldownIntervalRef.current !== null) {
        clearInterval(stickerCooldownIntervalRef.current);
        stickerCooldownIntervalRef.current = null;
      }
    }, 100);
  }, []);

  const showBubbleFeedback = useCallback((message: string) => {
    if (bubbleFeedbackTimerRef.current !== null) {
      clearTimeout(bubbleFeedbackTimerRef.current);
    }
    setBubbleFeedback(message);
    bubbleFeedbackTimerRef.current = setTimeout(() => {
      setBubbleFeedback(null);
      bubbleFeedbackTimerRef.current = null;
    }, MEMBER_FEEDBACK_DURATION_MS);
  }, []);

  const showMemberFeedback = useCallback((message: string) => {
    if (feedbackTimerRef.current !== null) {
      clearTimeout(feedbackTimerRef.current);
    }
    setMemberFeedback(message);
    feedbackTimerRef.current = setTimeout(() => {
      setMemberFeedback(null);
      feedbackTimerRef.current = null;
    }, MEMBER_FEEDBACK_DURATION_MS);
  }, []);

  const closeNewGroupSheet = useCallback(() => {
    setNewGroupOpen(false);
    setNewGroupMemberSearch('');
    setNewGroupError(null);
  }, []);

  const handleOpenChatInfo = useCallback(() => {
    setMoreMenuOpen(false);
    setChatInfoOpen(true);
  }, []);

  const closeChatInfoSheet = useCallback(() => {
    setChatInfoOpen(false);
    setAddMembersOpen(false);
    setAddMemberSearch('');
    setSelectedAddUsers([]);
    setAddMembersError(null);
    setGroupAvatarError(null);
    setEditingNicknameMemberId(null);
    setNicknameDraft('');
    setNicknameError(null);
    setBubbleFeedback(null);
    if (bubbleFeedbackTimerRef.current !== null) {
      clearTimeout(bubbleFeedbackTimerRef.current);
      bubbleFeedbackTimerRef.current = null;
    }
  }, []);

  const closeEmojiPicker = useCallback(() => {
    const wasComposerTray =
      emojiPickerOpenRef.current && !reactionPickerMessageIdRef.current;
    emojiPickerOpenRef.current = false;
    reactionPickerMessageIdRef.current = null;
    setEmojiPickerOpen(false);
    setReactionPickerMessageId(null);
    if (wasComposerTray) {
      setInputCaretMode({
        selector: '#chat-message-input',
        inputMode: 'text',
        keepFocus: false,
      });
      setComposerFocused(false);
      if (messageDraftRef.current.trim().length === 0) {
        setComposerActionsCollapsed(false);
      }
    }
  }, []);

  const newGroupSwipe = useSheetSwipeDismiss(closeNewGroupSheet);
  const chatInfoSwipe = useSheetSwipeDismiss(closeChatInfoSheet);

  const lastInitialConvIdRef = useRef<string | undefined>(initialConversationId);
  const lastChatNavNonceRef = useRef<number>(chatNavigationNonce);
  useEffect(() => {
    const idChanged = initialConversationId !== lastInitialConvIdRef.current;
    const nonceChanged = chatNavigationNonce !== lastChatNavNonceRef.current;
    if (idChanged || nonceChanged) {
      lastInitialConvIdRef.current = initialConversationId;
      lastChatNavNonceRef.current = chatNavigationNonce;
      if (initialConversationId) {
        setSelectedConversationId(initialConversationId);
      }
    }
    if (initialConversationId && !isBubbleMode) {
      clearChatRouteConversation();
    }
  }, [initialConversationId, chatNavigationNonce, isBubbleMode, clearChatRouteConversation]);

  const isThreadOpen = auth.isLoggedIn && Boolean(selectedConversationId);
  useEffect(() => {
    setChatThreadActive(isThreadOpen);
    return () => {
      setChatThreadActive(false);
    };
  }, [isThreadOpen, setChatThreadActive]);

  useEffect(() => {
    setActiveChatConversationId(auth.isLoggedIn ? selectedConversationId : null);
    return () => {
      setActiveChatConversationId(null);
    };
  }, [auth.isLoggedIn, selectedConversationId, setActiveChatConversationId]);

  // Rule: Opening a chat thread X in the main app dismisses ONLY bubble X (preserving other active bubbles).
  const lastDismissedBubbleConvRef = useRef<string | null>(null);
  useEffect(() => {
    if (isBubbleMode || !auth.isLoggedIn || !selectedConversationId) {
      lastDismissedBubbleConvRef.current = null;
      return;
    }
    if (!chatBubble || !chatBubble.nativeBubbleStatus.bubblesSupported) {
      return;
    }
    if (lastDismissedBubbleConvRef.current === selectedConversationId) {
      return;
    }
    lastDismissedBubbleConvRef.current = selectedConversationId;
    void chatBubble.dismissSystemBubble(selectedConversationId);
  }, [auth.isLoggedIn, chatBubble, isBubbleMode, selectedConversationId]);

  // Rule: When Android OS Bubble X opens (BubbleChatActivity.onResume), close thread X in MainActivity
  // only if MainActivity is currently viewing conversation X (or no specific ID was provided).
  useEffect(() => {
    if (isBubbleMode) {
      return;
    }
    const lynxRuntime = getLynxRuntime() as
      | {
          getJSModule?: (name: string) => {
            addListener?: (eventName: string, fn: (...args: unknown[]) => void) => void;
            removeListener?: (eventName: string, fn: (...args: unknown[]) => void) => void;
          };
          GlobalEventEmitter?: {
            addListener?: (eventName: string, fn: (...args: unknown[]) => void) => void;
            removeListener?: (eventName: string, fn: (...args: unknown[]) => void) => void;
          };
        }
      | undefined;
    const emitter =
      typeof lynxRuntime?.getJSModule === 'function'
        ? lynxRuntime.getJSModule('GlobalEventEmitter')
        : lynxRuntime?.GlobalEventEmitter;
    if (!emitter || typeof emitter.addListener !== 'function') {
      return;
    }
    const handleCloseChatThread = (...args: unknown[]) => {
      const first = Array.isArray(args[0]) ? args[0][0] : args[0];
      let targetConvId = '';
      if (typeof first === 'string') {
        targetConvId = first.trim();
      } else if (first && typeof first === 'object') {
        const rec = first as { conversationId?: unknown };
        if (typeof rec.conversationId === 'string') {
          targetConvId = rec.conversationId.trim();
        }
      }
      if (targetConvId && selectedConversationIdRef.current !== targetConvId) {
        return;
      }
      closeChatInfoSheet();
      setSelectedConversationId(null);
      clearChatRouteConversation();
    };
    emitter.addListener('closeChatThread', handleCloseChatThread);
    return () => {
      try {
        emitter.removeListener?.('closeChatThread', handleCloseChatThread);
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [closeChatInfoSheet, clearChatRouteConversation, isBubbleMode]);

  // Android back handler for ALL sheets (moreMenuOpen, emojiPickerOpen, reactionPickerMessageId, quickReactMessageId, newGroupOpen, chatInfoOpen, addMembersOpen) and thread exit.
  // In Android OS Bubble mode, only intercept Back while an overlay sheet is open so Back at the
  // root chat thread lets Android SystemUI natively collapse the bubble instead of navigating away.
  useEffect(() => {
    const hasSheetOpen =
      moreMenuOpen ||
      newGroupOpen ||
      chatInfoOpen ||
      addMembersOpen ||
      emojiPickerOpen ||
      Boolean(reactionPickerMessageId) ||
      Boolean(quickReactMessageId);
    if (!auth.isLoggedIn || (isBubbleMode ? !hasSheetOpen : !selectedConversationId && !hasSheetOpen)) {
      return;
    }
    return registerBackHandler('chat-overlays-and-thread', 20, () => {
      if (moreMenuOpen) {
        setMoreMenuOpen(false);
        return true;
      }
      if (emojiPickerOpen || reactionPickerMessageId) {
        closeEmojiPicker();
        return true;
      }
      if (quickReactMessageId) {
        setQuickReactMessageId(null);
        return true;
      }
      if (newGroupOpen) {
        closeNewGroupSheet();
        return true;
      }
      if (addMembersOpen) {
        setAddMembersOpen(false);
        setAddMemberSearch('');
        setAddMembersError(null);
        return true;
      }
      if (editingNicknameMemberId) {
        setEditingNicknameMemberId(null);
        setNicknameDraft('');
        setNicknameError(null);
        return true;
      }
      if (chatInfoOpen) {
        closeChatInfoSheet();
        return true;
      }
      if (selectedConversationId && !isBubbleMode) {
        setSelectedConversationId(null);
        clearChatRouteConversation();
        return true;
      }
      return false;
    });
  }, [
    auth.isLoggedIn,
    selectedConversationId,
    moreMenuOpen,
    newGroupOpen,
    chatInfoOpen,
    addMembersOpen,
    editingNicknameMemberId,
    emojiPickerOpen,
    reactionPickerMessageId,
    quickReactMessageId,
    isBubbleMode,
    closeEmojiPicker,
    closeNewGroupSheet,
    closeChatInfoSheet,
    clearChatRouteConversation,
    registerBackHandler,
  ]);

  const wasLoggedInRef = useRef<boolean>(auth.isLoggedIn);
  useEffect(() => {
    if (auth.isLoggedIn) {
      void refreshChatConversations();
    } else if (wasLoggedInRef.current) {
      setSelectedConversationId(null);
      setNewGroupOpen(false);
      setNewGroupSelectedUsers([]);
      setChatInfoOpen(false);
      setAddMembersOpen(false);
      setSelectedAddUsers([]);
      setMemberFeedback(null);
      setListError(null);
      setMoreMenuOpen(false);
      setEmojiPickerOpen(false);
      setReactionPickerMessageId(null);
      emojiPickerOpenRef.current = false;
      reactionPickerMessageIdRef.current = null;
      resetComposerSelection(false);
      setInputCaretMode({
        selector: '#chat-message-input',
        inputMode: 'text',
        keepFocus: false,
      });
      setQuickReactMessageId(null);
      setAttachmentError(null);
      setStickerFeedback(null);
      replyingToRef.current = null;
      setReplyingTo(null);
      setComposerFocused(false);
      setComposerActionsCollapsed(false);
      setHighlightedMessageId(null);
      clearSwipeGesture();
    }
    wasLoggedInRef.current = auth.isLoggedIn;
  }, [auth.isLoggedIn, refreshChatConversations, clearSwipeGesture, resetComposerSelection]);

  // Listen for live DOM caret selection updates and keyboard-restore taps from host shell
  useEffect(() => {
    if (!isThreadOpen || !selectedConversationId) {
      return;
    }
    const emitter = getChatGlobalEventEmitter();
    if (!emitter || typeof emitter.addListener !== 'function') {
      return;
    }
    const onInputSelectionChanged = (...args: unknown[]) => {
      const first = Array.isArray(args[0]) ? args[0][0] : args[0];
      if (!first || typeof first !== 'object') {
        return;
      }
      const rec = first as {
        selector?: unknown;
        selectionStart?: unknown;
        selectionEnd?: unknown;
      };
      if (
        typeof rec.selector === 'string' &&
        rec.selector.trim() &&
        rec.selector.trim() !== '#chat-message-input'
      ) {
        return;
      }
      if (typeof rec.selectionStart === 'number' && Number.isFinite(rec.selectionStart)) {
        const end =
          typeof rec.selectionEnd === 'number' && Number.isFinite(rec.selectionEnd)
            ? rec.selectionEnd
            : rec.selectionStart;
        handleComposerSelectionChange({ start: rec.selectionStart, end });
      }
    };
    const onComposerInputRestoreKeyboard = (...args: unknown[]) => {
      const first = Array.isArray(args[0]) ? args[0][0] : args[0];
      if (first && typeof first === 'object') {
        const rec = first as { selectionStart?: unknown; selectionEnd?: unknown };
        if (typeof rec.selectionStart === 'number' && Number.isFinite(rec.selectionStart)) {
          const end =
            typeof rec.selectionEnd === 'number' && Number.isFinite(rec.selectionEnd)
              ? rec.selectionEnd
              : rec.selectionStart;
          handleComposerSelectionChange({ start: rec.selectionStart, end });
        }
      }
      handleComposerInputWrapTap();
    };
    emitter.addListener('inputSelectionChanged', onInputSelectionChanged);
    emitter.addListener('composerInputRestoreKeyboard', onComposerInputRestoreKeyboard);
    return () => {
      try {
        emitter.removeListener?.('inputSelectionChanged', onInputSelectionChanged);
        emitter.removeListener?.('composerInputRestoreKeyboard', onComposerInputRestoreKeyboard);
      } catch {
        // Ignore emitter cleanup failures
      }
    };
  }, [
    isThreadOpen,
    selectedConversationId,
    handleComposerSelectionChange,
    handleComposerInputWrapTap,
  ]);

  // Lazy-load shared Capybara sticker catalog once when opening the Sticker tab
  useEffect(() => {
    if (!emojiPickerOpen || pickerTab !== 'sticker') {
      return;
    }
    let cancelled = false;
    void loadChatStickerPacks().then((packs) => {
      if (cancelled || packs.length === 0) {
        return;
      }
      setStickerPacks(packs);
      setActiveStickerPackId((prev) =>
        packs.some((pack) => pack.id === prev) ? prev : packs[0].id,
      );
    });
    return () => {
      cancelled = true;
    };
  }, [emojiPickerOpen, pickerTab]);

  // Sync real device keyboard height from AndroidBridge, CSS var, CustomEvent, GlobalEventEmitter,
  // and visualViewport delta fallback so the inline Emoji/Sticker tray matches system keyboard height.
  useEffect(() => {
    if (!isThreadOpen || !selectedConversationId) {
      return;
    }

    const applyKeyboardMetrics = (metrics: KeyboardMetricsDetail | null) => {
      if (!metrics) {
        return;
      }
      imeVisibleRef.current = metrics.visible;
      if (metrics.heightDp > 0) {
        persistKeyboardHeight(metrics.heightDp);
        setMeasuredKeyboardHeightDp((prev) =>
          prev === metrics.heightDp ? prev : metrics.heightDp,
        );
      }
      const nextWidth =
        metrics.viewportWidth && metrics.viewportWidth > 0
          ? Math.round(metrics.viewportWidth)
          : 0;
      const widthChanged =
        nextWidth > 0 &&
        lastThreadWidthRef.current > 0 &&
        Math.abs(nextWidth - lastThreadWidthRef.current) > VIEWPORT_WIDTH_RESET_THRESHOLD_PX;

      if (metrics.viewportHeight && metrics.viewportHeight > 0) {
        const rounded = Math.round(metrics.viewportHeight);
        if (widthChanged) {
          lastThreadWidthRef.current = nextWidth;
          maxThreadViewportHeightRef.current = rounded;
          setThreadViewportHeightPx(rounded);
        } else {
          if (nextWidth > 0 && lastThreadWidthRef.current <= 0) {
            lastThreadWidthRef.current = nextWidth;
          }
          if (rounded > maxThreadViewportHeightRef.current) {
            maxThreadViewportHeightRef.current = rounded;
            setThreadViewportHeightPx(rounded);
          }
        }
      } else if (widthChanged) {
        lastThreadWidthRef.current = nextWidth;
      }
    };

    const initial = readInitialKeyboardMetrics();
    applyKeyboardMetrics(initial);
    requestHostKeyboardMetrics(applyKeyboardMetrics);

    const cleanups: Array<() => void> = [];

    const emitter = getChatGlobalEventEmitter();
    if (emitter && typeof emitter.addListener === 'function') {
      const onKeyboardMetricsChanged = (...args: unknown[]) => {
        applyKeyboardMetrics(parseKeyboardMetricsPayload(args[0]));
      };
      emitter.addListener('keyboardMetricsChanged', onKeyboardMetricsChanged);
      cleanups.push(() => {
        try {
          emitter.removeListener?.('keyboardMetricsChanged', onKeyboardMetricsChanged);
        } catch {
          // Ignore emitter cleanup failures
        }
      });
    }

    try {
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        const onWindowKeyboardMetrics = (evt: Event) => {
          const detail = (evt as CustomEvent<unknown>).detail;
          applyKeyboardMetrics(parseKeyboardMetricsPayload(detail));
        };
        window.addEventListener(KEYBOARD_METRICS_EVENT, onWindowKeyboardMetrics);
        cleanups.push(() => {
          window.removeEventListener(KEYBOARD_METRICS_EVENT, onWindowKeyboardMetrics);
        });

        let baselineHeight = Math.max(
          maxThreadViewportHeightRef.current,
          typeof window.innerHeight === 'number' && window.innerHeight > 0
            ? Math.round(window.innerHeight)
            : 0,
          typeof window.visualViewport?.height === 'number' && window.visualViewport.height > 0
            ? Math.round(window.visualViewport.height)
            : 0,
        );
        let baselineWidth =
          (typeof window.visualViewport?.width === 'number' &&
          Number.isFinite(window.visualViewport.width) &&
          window.visualViewport.width > 0
            ? Math.round(window.visualViewport.width)
            : 0) ||
          (typeof window.innerWidth === 'number' &&
          Number.isFinite(window.innerWidth) &&
          window.innerWidth > 0
            ? Math.round(window.innerWidth)
            : 0) ||
          lastThreadWidthRef.current;

        if (baselineHeight > 0) {
          maxThreadViewportHeightRef.current = baselineHeight;
          setThreadViewportHeightPx(baselineHeight);
        }
        if (baselineWidth > 0) {
          lastThreadWidthRef.current = baselineWidth;
        }

        const handleViewportMetricsFallback = () => {
          const vvHeight =
            typeof window.visualViewport?.height === 'number' &&
            Number.isFinite(window.visualViewport.height) &&
            window.visualViewport.height > 0
              ? Math.round(window.visualViewport.height)
              : 0;
          const winHeight =
            typeof window.innerHeight === 'number' &&
            Number.isFinite(window.innerHeight) &&
            window.innerHeight > 0
              ? Math.round(window.innerHeight)
              : 0;
          const vvWidth =
            typeof window.visualViewport?.width === 'number' &&
            Number.isFinite(window.visualViewport.width) &&
            window.visualViewport.width > 0
              ? Math.round(window.visualViewport.width)
              : 0;
          const winWidth =
            typeof window.innerWidth === 'number' &&
            Number.isFinite(window.innerWidth) &&
            window.innerWidth > 0
              ? Math.round(window.innerWidth)
              : 0;
          const currentHeight = vvHeight || winHeight;
          const currentWidth = vvWidth || winWidth;
          if (currentHeight <= 0) {
            return;
          }

          if (
            currentWidth > 0 &&
            baselineWidth > 0 &&
            Math.abs(currentWidth - baselineWidth) > VIEWPORT_WIDTH_RESET_THRESHOLD_PX
          ) {
            // Orientation or window width change: reset resting baseline and do not measure keyboard.
            baselineWidth = currentWidth;
            baselineHeight = currentHeight;
            lastThreadWidthRef.current = currentWidth;
            maxThreadViewportHeightRef.current = currentHeight;
            setThreadViewportHeightPx(currentHeight);
            imeVisibleRef.current = false;
            return;
          }
          if (currentWidth > 0 && baselineWidth <= 0) {
            baselineWidth = currentWidth;
            lastThreadWidthRef.current = currentWidth;
          }

          if (currentHeight > baselineHeight) {
            baselineHeight = currentHeight;
          }
          const delta = baselineHeight - currentHeight;
          const innerVvDelta = winHeight > 0 && vvHeight > 0 ? winHeight - vvHeight : 0;
          const bridge = (
            window as unknown as {
              AndroidBridge?: { getKeyboardHeightDp?: () => number };
            }
          ).AndroidBridge;
          const nativeHeight =
            typeof bridge?.getKeyboardHeightDp === 'function'
              ? normalizeMeasuredKeyboardHeight(bridge.getKeyboardHeightDp())
              : null;
          const canMeasureFallback = innerVvDelta >= 120 || isEditableElementFocused();

          if (!nativeHeight && delta >= 120 && canMeasureFallback) {
            const measured = normalizeMeasuredKeyboardHeight(delta);
            if (measured) {
              applyKeyboardMetrics({
                heightDp: measured,
                visible: true,
                measured: true,
              });
            }
          } else if (delta < 80) {
            imeVisibleRef.current = false;
            if (currentHeight > maxThreadViewportHeightRef.current) {
              maxThreadViewportHeightRef.current = currentHeight;
              setThreadViewportHeightPx(currentHeight);
            }
          }
        };

        window.visualViewport?.addEventListener?.('resize', handleViewportMetricsFallback);
        window.addEventListener('resize', handleViewportMetricsFallback);
        cleanups.push(() => {
          window.visualViewport?.removeEventListener?.('resize', handleViewportMetricsFallback);
          window.removeEventListener('resize', handleViewportMetricsFallback);
        });
      }
    } catch {
      // Ignore DOM listener errors in worker-only runtimes
    }

    return () => {
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, [isThreadOpen, selectedConversationId]);

  // Keep newest messages visible when Android IME opens or viewport shrinks ONLY when
  // the user is already at the bottom of the thread (never pull them down while reading older messages).
  useEffect(() => {
    if (!isThreadOpen || !selectedConversationId) {
      return;
    }

    let disposed = false;
    let attachedScrollEl: ScrollContainerElementLike | null = null;
    let domScrollCleanup: (() => void) | null = null;
    let domResizeObserver: ResizeObserver | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let retryAttempts = 0;

    const cleanups: Array<() => void> = [];

    const attachDomObservers = (): boolean => {
      const domEl = findChatScrollElement();
      if (!domEl) {
        return false;
      }
      if (attachedScrollEl === domEl) {
        return true;
      }
      domScrollCleanup?.();
      domScrollCleanup = null;
      domResizeObserver?.disconnect();
      domResizeObserver = null;
      attachedScrollEl = domEl;

      measureScrollContainerHeight();

      if (typeof domEl.addEventListener === 'function') {
        const onDomScroll = (evt: Event) => {
          handleMessagesScroll(evt as unknown as ChatScrollEventLike);
        };
        domEl.addEventListener('scroll', onDomScroll);
        domScrollCleanup = () => {
          domEl.removeEventListener?.('scroll', onDomScroll);
        };
      }

      const ResizeObserverCtor =
        typeof ResizeObserver === 'function'
          ? ResizeObserver
          : typeof window !== 'undefined' &&
              typeof (window as unknown as { ResizeObserver?: typeof ResizeObserver })
                .ResizeObserver === 'function'
            ? (window as unknown as { ResizeObserver: typeof ResizeObserver }).ResizeObserver
            : undefined;

      if (typeof ResizeObserverCtor === 'function') {
        try {
          domResizeObserver = new ResizeObserverCtor((entries) => {
            const entryHeight = entries[0]?.contentRect?.height;
            const nextHeight =
              typeof entryHeight === 'number' && Number.isFinite(entryHeight) && entryHeight > 0
                ? entryHeight
                : domEl.clientHeight;
            if (typeof nextHeight === 'number' && nextHeight > 0) {
              handleViewportHeightChange(nextHeight);
            }
          });
          domResizeObserver.observe(domEl as unknown as Element);
        } catch {
          domResizeObserver = null;
        }
      }

      return true;
    };

    const scheduleDomAttachRetry = () => {
      if (disposed || attachedScrollEl || retryAttempts >= 8) {
        return;
      }
      retryAttempts += 1;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        if (disposed || attachedScrollEl) {
          return;
        }
        if (!attachDomObservers()) {
          scheduleDomAttachRetry();
        }
      }, 16);
    };

    measureScrollContainerHeight();
    if (typeof document !== 'undefined' && !attachDomObservers()) {
      const tryAttachSoon = () => {
        if (!disposed && !attachedScrollEl && !attachDomObservers()) {
          scheduleDomAttachRetry();
        }
      };
      if (typeof queueMicrotask === 'function') {
        queueMicrotask(tryAttachSoon);
      } else {
        scheduleDomAttachRetry();
      }
    }

    cleanups.push(() => {
      disposed = true;
      if (retryTimer !== null) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      domScrollCleanup?.();
      domScrollCleanup = null;
      domResizeObserver?.disconnect();
      domResizeObserver = null;
      attachedScrollEl = null;
    });

    const handleImeInsetsPayload = (payload: ImeInsetsPayload | null) => {
      if (!payload) {
        return;
      }
      imeVisibleRef.current = payload.imeVisible;
      const highestKnown = Math.max(
        maxThreadViewportHeightRef.current,
        payload.previousViewportHeight ? Math.round(payload.previousViewportHeight) : 0,
        payload.viewportHeight ? Math.round(payload.viewportHeight) : 0,
      );
      if (highestKnown > maxThreadViewportHeightRef.current) {
        maxThreadViewportHeightRef.current = highestKnown;
        setThreadViewportHeightPx(highestKnown);
      }
      if (
        payload.previousViewportHeight &&
        payload.viewportHeight &&
        payload.viewportHeight < payload.previousViewportHeight - 1
      ) {
        preShrinkClientHeightRef.current = Math.max(
          preShrinkClientHeightRef.current,
          lastClientHeightRef.current || payload.previousViewportHeight,
        );
      }
      if (payload.viewportHeight) {
        handleViewportHeightChange(payload.viewportHeight);
      }
      if (payload.imeVisible || payload.shrunk) {
        shrinkGuardUntilRef.current = Date.now() + SHRINK_GUARD_WINDOW_MS;
        if (isAtBottomRef.current) {
          scheduleKeyboardPinToBottom();
        }
      }
    };

    const emitter = getChatGlobalEventEmitter();
    if (emitter && typeof emitter.addListener === 'function') {
      const onImeEvent = (...args: unknown[]) => {
        handleImeInsetsPayload(extractImeInsetsPayload(args[0]));
      };
      emitter.addListener('imeInsetsChanged', onImeEvent);
      cleanups.push(() => {
        try {
          emitter.removeListener?.('imeInsetsChanged', onImeEvent);
        } catch {
          // Ignore emitter cleanup failures
        }
      });
    }

    try {
      const win =
        typeof window !== 'undefined' ? (window as unknown as ChatViewportWindowLike) : undefined;
      if (win) {
        let lastVvHeight =
          typeof win.visualViewport?.height === 'number' &&
          Number.isFinite(win.visualViewport.height) &&
          win.visualViewport.height > 0
            ? win.visualViewport.height
            : 0;
        let lastWinHeight =
          typeof win.innerHeight === 'number' &&
          Number.isFinite(win.innerHeight) &&
          win.innerHeight > 0
            ? win.innerHeight
            : 0;

        const handleHostResize = (source: 'vv' | 'window') => {
          const currentEl = findChatScrollElement();
          const currentDomHeight =
            currentEl && typeof currentEl.clientHeight === 'number' && currentEl.clientHeight > 0
              ? currentEl.clientHeight
              : 0;
          const prevKnownClientHeight = lastClientHeightRef.current;

          if (
            currentDomHeight > 0 &&
            prevKnownClientHeight > 0 &&
            Math.abs(currentDomHeight - prevKnownClientHeight) > 1
          ) {
            handleViewportHeightChange(currentDomHeight);
          }

          if (source === 'vv') {
            const nextVvHeight =
              typeof win.visualViewport?.height === 'number' &&
              Number.isFinite(win.visualViewport.height) &&
              win.visualViewport.height > 0
                ? win.visualViewport.height
                : 0;
            if (nextVvHeight > 0) {
              const prevVvHeight = lastVvHeight;
              lastVvHeight = nextVvHeight;
              if (prevVvHeight > 0 && nextVvHeight < prevVvHeight - 1) {
                preShrinkClientHeightRef.current = Math.max(
                  preShrinkClientHeightRef.current,
                  lastClientHeightRef.current || prevVvHeight,
                );
                shrinkGuardUntilRef.current = Date.now() + SHRINK_GUARD_WINDOW_MS;
                if (isAtBottomRef.current) {
                  scheduleKeyboardPinToBottom();
                }
              } else if (
                prevVvHeight > 0 &&
                nextVvHeight > prevVvHeight + 1 &&
                currentDomHeight <= 0
              ) {
                handleViewportHeightChange(nextVvHeight);
              }
            }
          } else {
            const nextWinHeight =
              typeof win.innerHeight === 'number' &&
              Number.isFinite(win.innerHeight) &&
              win.innerHeight > 0
                ? win.innerHeight
                : 0;
            if (nextWinHeight > 0) {
              const prevWinHeight = lastWinHeight;
              lastWinHeight = nextWinHeight;
              if (prevWinHeight > 0 && nextWinHeight < prevWinHeight - 1) {
                preShrinkClientHeightRef.current = Math.max(
                  preShrinkClientHeightRef.current,
                  lastClientHeightRef.current || prevWinHeight,
                );
                shrinkGuardUntilRef.current = Date.now() + SHRINK_GUARD_WINDOW_MS;
                if (isAtBottomRef.current) {
                  scheduleKeyboardPinToBottom();
                }
              } else if (
                prevWinHeight > 0 &&
                nextWinHeight > prevWinHeight + 1 &&
                currentDomHeight <= 0
              ) {
                handleViewportHeightChange(nextWinHeight);
              }
            }
          }
        };

        const vv = win.visualViewport;
        if (vv && typeof vv.addEventListener === 'function') {
          const onVvResize = () => handleHostResize('vv');
          vv.addEventListener('resize', onVvResize);
          cleanups.push(() => {
            vv.removeEventListener?.('resize', onVvResize);
          });
        }

        if (typeof win.addEventListener === 'function') {
          const onWinResize = () => handleHostResize('window');
          win.addEventListener('resize', onWinResize);
          cleanups.push(() => {
            win.removeEventListener?.('resize', onWinResize);
          });
        }

        const previousImeHook = win.__cncImeInsets;
        const wrappedImeHook = (imeBottomDp: number, imeVisible: boolean) => {
          handleImeInsetsPayload(extractImeInsetsPayload({ imeBottom: imeBottomDp, imeVisible }));
          if (typeof previousImeHook === 'function') {
            previousImeHook(imeBottomDp, imeVisible);
          }
        };
        win.__cncImeInsets = wrappedImeHook;
        cleanups.push(() => {
          if (win.__cncImeInsets === wrappedImeHook) {
            if (previousImeHook) {
              win.__cncImeInsets = previousImeHook;
            } else {
              delete win.__cncImeInsets;
            }
          }
        });
      }
    } catch {
      // Ignore browser viewport listener failures in non-DOM runtimes
    }

    return () => {
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, [
    isThreadOpen,
    selectedConversationId,
    measureScrollContainerHeight,
    handleMessagesScroll,
    handleViewportHeightChange,
    scheduleKeyboardPinToBottom,
  ]);

  // Debounced user directory search when creating a group or adding group members
  const activePickerQuery = addMembersOpen ? addMemberSearch : newGroupMemberSearch;
  useEffect(() => {
    if (!auth.token || (!newGroupOpen && !addMembersOpen)) {
      return;
    }
    let cancelled = false;
    setDirectoryLoading(true);
    const trimmed = activePickerQuery.trim();
    const delay = trimmed ? USER_PICKER_DEBOUNCE_MS : 0;

    const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
      getChatUsers(trimmed, 30, auth.token ?? undefined)
        .then((res) => {
          if (!cancelled) {
            setDirectoryUsers(res.users);
          }
        })
        .catch(() => {
          // Keep existing directory snapshot on transient search error
        })
        .finally(() => {
          if (!cancelled) {
            setDirectoryLoading(false);
          }
        });
    }, delay);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [auth.token, newGroupOpen, addMembersOpen, activePickerQuery]);

  // Debounced user search for starting new DMs from list view
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!auth.token || !trimmed) {
      setSearchUsers([]);
      setSearchingUsers(false);
      return;
    }
    let cancelled = false;
    setSearchingUsers(true);

    const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
      getChatUsers(trimmed, 20, auth.token ?? undefined)
        .then((res) => {
          if (!cancelled) {
            setSearchUsers(res.users);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setSearchUsers([]);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setSearchingUsers(false);
          }
        });
    }, USER_PICKER_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [auth.token, searchQuery]);

  // Reset thread UI overlays and scroll state when switching conversations
  useEffect(() => {
    messageDraftRef.current = '';
    setMessageDraft('');
    resetComposerSelection(false);
    setSendError(null);
    setAttachmentError(null);
    setMessagesError(null);
    setChatInfoOpen(false);
    setMoreMenuOpen(false);
    setAddMembersOpen(false);
    emojiPickerOpenRef.current = false;
    reactionPickerMessageIdRef.current = null;
    setEmojiPickerOpen(false);
    setReactionPickerMessageId(null);
    setInputCaretMode({
      selector: '#chat-message-input',
      inputMode: 'text',
      keepFocus: false,
    });
    setQuickReactMessageId(null);
    setQuickReactPlacement('top');
    clearLongPressTimer();
    clearSwipeGesture();
    replyingToRef.current = null;
    setReplyingTo(null);
    setComposerFocused(false);
    setComposerActionsCollapsed(false);
    setHighlightedMessageId(null);
    if (highlightTimerRef.current !== null) {
      clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
    setStickerFeedback(null);
    setSelectedAddUsers([]);
    setAddMemberSearch('');
    setAddMembersError(null);
    setMemberFeedback(null);
    if (selectedConversationId) {
      setBubbleFeedback(null);
      if (bubbleFeedbackTimerRef.current !== null) {
        clearTimeout(bubbleFeedbackTimerRef.current);
        bubbleFeedbackTimerRef.current = null;
      }
    }
    if (feedbackTimerRef.current !== null) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
    clearScheduledRepins();
    isAtBottomRef.current = true;
    lastClientHeightRef.current = 0;
    preShrinkClientHeightRef.current = 0;
    lastScrollHeightRef.current = 0;
    lastScrollTopRef.current = 0;
    shrinkGuardUntilRef.current = 0;
    if (!selectedConversationId) {
      lastScrolledConversationIdRef.current = null;
      lastRenderedMessageIdRef.current = null;
    }
    lastMarkedReadKeyRef.current = '';
  }, [selectedConversationId, clearLongPressTimer, clearScheduledRepins, clearSwipeGesture]);

  // Load thread messages when selecting a conversation or tapping Refresh
  useEffect(() => {
    if (!auth.token || !selectedConversationId) {
      return;
    }
    let cancelled = false;
    setMessagesLoading(true);
    setMessagesError(null);

    getChatMessages(selectedConversationId, 50, auth.token)
      .then((res) => {
        if (cancelled) {
          return;
        }
        if (res.conversation.id) {
          upsertChatConversation(res.conversation);
        }
        setConversationMessages(selectedConversationId, res.messages);
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          setListError(t('chat.accessDeniedNotice'));
          setSelectedConversationId(null);
          setChatInfoOpen(false);
          setAddMembersOpen(false);
          return;
        }
        setMessagesError(
          err instanceof Error && err.message ? err.message : t('chat.loadMessagesError'),
        );
      })
      .finally(() => {
        if (!cancelled) {
          setMessagesLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    auth.token,
    selectedConversationId,
    messagesReloadTick,
    upsertChatConversation,
    setConversationMessages,
    t,
  ]);

  const activeConversation = useMemo(() => {
    if (!selectedConversationId) {
      return null;
    }
    return chatConversations.find((c) => c.id === selectedConversationId) ?? null;
  }, [chatConversations, selectedConversationId]);
  activeConversationRef.current = activeConversation;

  const activeMessages = useMemo(() => {
    if (!selectedConversationId) {
      return [];
    }
    return chatMessagesByConversation[selectedConversationId] ?? [];
  }, [chatMessagesByConversation, selectedConversationId]);
  activeMessagesRef.current = activeMessages;

  const activeThreadMessagesEntry = selectedConversationId
    ? chatMessagesByConversation[selectedConversationId]
    : undefined;
  useEffect(() => {
    if (activeThreadMessagesEntry !== undefined) {
      setMessagesError(null);
    }
  }, [activeThreadMessagesEntry]);

  const existingMemberIds = useMemo(() => {
    const ids = new Set<string>();
    if (auth.userId) {
      ids.add(auth.userId);
    }
    for (const member of activeConversation?.members ?? []) {
      if (member.id) {
        ids.add(member.id);
      }
    }
    return ids;
  }, [activeConversation?.members, auth.userId]);

  const effectiveGroupMemberCount = useMemo(() => {
    if (!activeConversation) {
      return 0;
    }
    return Math.max(activeConversation.members.length, activeConversation.memberCount || 0);
  }, [activeConversation]);

  const remainingGroupSlots = useMemo(
    () => Math.max(0, MAX_GROUP_MEMBERS - effectiveGroupMemberCount),
    [effectiveGroupMemberCount],
  );

  // Prune users who were concurrently added to the group via SSE
  useEffect(() => {
    if (!activeConversation || activeConversation.kind !== 'group') {
      return;
    }
    setSelectedAddUsers((prev) => {
      const pruned = prev.filter((u) => !existingMemberIds.has(u.id));
      return pruned.length === prev.length ? prev : pruned;
    });
  }, [activeConversation, existingMemberIds]);

  const sharedPostsInThread = useMemo<ISharedPostPreview[]>(() => {
    const seen = new Set<string>();
    const posts: ISharedPostPreview[] = [];
    for (let i = activeMessages.length - 1; i >= 0; i -= 1) {
      const sp = activeMessages[i]?.sharedPost;
      if (!sp) {
        continue;
      }
      const key = sp.id || sp.slug;
      if (!key || seen.has(key)) {
        continue;
      }
      seen.add(key);
      posts.push(sp);
    }
    return posts;
  }, [activeMessages]);

  const sharedAttachmentsInThread = useMemo<IChatAttachment[]>(() => {
    const seen = new Set<string>();
    const files: IChatAttachment[] = [];
    for (let i = activeMessages.length - 1; i >= 0; i -= 1) {
      const list = activeMessages[i]?.attachments;
      if (!list || list.length === 0) {
        continue;
      }
      for (let j = list.length - 1; j >= 0; j -= 1) {
        const att = list[j];
        if (!att || !att.id || seen.has(att.id)) {
          continue;
        }
        seen.add(att.id);
        files.push(att);
      }
    }
    return files;
  }, [activeMessages]);

  const threadMediaAttachments = useMemo<IChatAttachment[]>(() => {
    const seen = new Set<string>();
    const media: IChatAttachment[] = [];
    for (let i = 0; i < activeMessages.length; i += 1) {
      const list = activeMessages[i]?.attachments;
      if (!list || list.length === 0) {
        continue;
      }
      for (let j = 0; j < list.length; j += 1) {
        const att = list[j];
        if (!att || !att.id || seen.has(att.id)) {
          continue;
        }
        if (isChatImageAttachment(att) || isChatVideoAttachment(att)) {
          seen.add(att.id);
          media.push(att);
        }
      }
    }
    return media;
  }, [activeMessages]);

  const sharedMediaInThread = useMemo<IChatAttachment[]>(
    () =>
      sharedAttachmentsInThread.filter(
        (att) => isChatImageAttachment(att) || isChatVideoAttachment(att),
      ),
    [sharedAttachmentsInThread],
  );

  const sharedFilesInThread = useMemo<IChatAttachment[]>(
    () =>
      sharedAttachmentsInThread.filter(
        (att) => !isChatImageAttachment(att) && !isChatVideoAttachment(att),
      ),
    [sharedAttachmentsInThread],
  );

  const memberNameMap = useMemo(() => {
    const map = new Map<string, string>();
    const isGroupConv = activeConversation?.kind === 'group';
    for (const member of activeConversation?.members ?? []) {
      if (member.id) {
        const nick = isGroupConv && typeof member.nickname === 'string' ? member.nickname.trim() : '';
        map.set(member.id, nick || member.fullName || member.username);
      }
    }
    if (activeConversation?.peerUser?.id) {
      map.set(
        activeConversation.peerUser.id,
        activeConversation.peerUser.fullName || activeConversation.peerUser.username,
      );
    }
    if (auth.userId && auth.user && !map.has(auth.userId)) {
      map.set(auth.userId, auth.user.fullName || auth.user.username);
    }
    return map;
  }, [activeConversation?.kind, activeConversation?.members, activeConversation?.peerUser, auth.user, auth.userId]);

  // Auto-scroll thread to newest message on initial open, own sent message,
  // or incoming peer SSE message ONLY when the user is already at the bottom.
  const latestMessage = activeMessages.length > 0 ? activeMessages[activeMessages.length - 1] : null;
  const latestMessageId = latestMessage?.id ?? null;
  const latestMessageSenderId = latestMessage?.sender?.id ?? null;

  useEffect(() => {
    if (!selectedConversationId || !latestMessageId) {
      return;
    }
    const isInitialConversationLoad =
      lastScrolledConversationIdRef.current !== selectedConversationId;
    if (isInitialConversationLoad) {
      lastScrolledConversationIdRef.current = selectedConversationId;
      lastRenderedMessageIdRef.current = latestMessageId;
      scrollMessagesToBottom({ force: true, smooth: false });
      return;
    }
    if (latestMessageId === lastRenderedMessageIdRef.current) {
      return;
    }
    lastRenderedMessageIdRef.current = latestMessageId;
    const isOwnMessage = Boolean(auth.userId && latestMessageSenderId === auth.userId);
    if (isOwnMessage) {
      scrollMessagesToBottom({ force: true, smooth: false });
    } else if (isAtBottomRef.current) {
      scrollMessagesToBottom({ smooth: false });
    }
  }, [
    selectedConversationId,
    latestMessageId,
    latestMessageSenderId,
    auth.userId,
    scrollMessagesToBottom,
  ]);

  // Single deduplicated markChatRead trigger for the active thread
  useEffect(() => {
    if (!activeConversation || activeConversation.unreadCount <= 0) {
      return;
    }
    const markKey = `${activeConversation.id}:${activeConversation.lastMessageAt}:${activeConversation.unreadCount}`;
    if (lastMarkedReadKeyRef.current === markKey) {
      return;
    }
    lastMarkedReadKeyRef.current = markKey;
    void markChatRead(activeConversation.id);
  }, [
    activeConversation?.id,
    activeConversation?.unreadCount,
    activeConversation?.lastMessageAt,
    markChatRead,
  ]);

  const filteredConversations = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return chatConversations.filter((conv) => {
      if (filter === 'groups' && conv.kind !== 'group') {
        return false;
      }
      if (filter === 'unread' && conv.unreadCount <= 0) {
        return false;
      }
      if (!query) {
        return true;
      }
      const haystack = [
        conv.title,
        conv.peerUser?.fullName ?? '',
        conv.peerUser?.username ?? '',
        ...conv.members.map((m) => `${m.nickname ?? ''} ${m.fullName} ${m.username}`),
        conv.lastMessagePreview,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [chatConversations, filter, searchQuery]);

  const groupCount = useMemo(
    () => chatConversations.filter((c) => c.kind === 'group').length,
    [chatConversations],
  );

  const unreadConvCount = useMemo(
    () => chatConversations.filter((c) => c.unreadCount > 0).length,
    [chatConversations],
  );

  const addableGroupUsers = useMemo(() => {
    if (!activeConversation || activeConversation.kind !== 'group') {
      return [];
    }
    return directoryUsers.filter((u) => !existingMemberIds.has(u.id));
  }, [activeConversation, directoryUsers, existingMemberIds]);

  const newGroupCandidates = useMemo(() => {
    if (!auth.userId) {
      return directoryUsers;
    }
    return directoryUsers.filter((u) => u.id !== auth.userId);
  }, [directoryUsers, auth.userId]);

  const selectedAddIdSet = useMemo(
    () => new Set(selectedAddUsers.map((u) => u.id)),
    [selectedAddUsers],
  );

  const newGroupSelectedIdSet = useMemo(
    () => new Set(newGroupSelectedUsers.map((u) => u.id)),
    [newGroupSelectedUsers],
  );

  const handleImageError = useCallback((key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  }, []);

  const handleToggleNewGroupMember = useCallback(
    (user: IChatUserDirectory) => {
      setNewGroupError(null);
      setNewGroupSelectedUsers((prev) => {
        if (prev.some((item) => item.id === user.id)) {
          return prev.filter((item) => item.id !== user.id);
        }
        if (prev.length + 1 >= MAX_GROUP_MEMBERS) {
          setNewGroupError(t('chat.maxMembersReached', { max: MAX_GROUP_MEMBERS }));
          return prev;
        }
        return [...prev, user];
      });
    },
    [t],
  );

  const handleRemoveNewGroupMember = useCallback((userId: string) => {
    setNewGroupError(null);
    setNewGroupSelectedUsers((prev) => prev.filter((item) => item.id !== userId));
  }, []);

  const handleCreateGroup = useCallback(async () => {
    if (!auth.token || newGroupSubmitting) {
      return;
    }
    const trimmedTitle = newGroupTitle.trim();
    if (!trimmedTitle) {
      setNewGroupError(t('chat.validationGroupTitle'));
      return;
    }
    if (newGroupSelectedUsers.length === 0) {
      setNewGroupError(t('chat.validationGroupMembers'));
      return;
    }
    if (newGroupSelectedUsers.length + 1 > MAX_GROUP_MEMBERS) {
      setNewGroupError(t('chat.maxMembersReached', { max: MAX_GROUP_MEMBERS }));
      return;
    }

    const memberIds = newGroupSelectedUsers.map((u) => u.id);
    setNewGroupSubmitting(true);
    setNewGroupError(null);
    try {
      const res = await createGroupChat(trimmedTitle, memberIds, auth.token);
      if (res.conversation.id) {
        upsertChatConversation(res.conversation);
        setNewGroupTitle('');
        setNewGroupSelectedUsers([]);
        setNewGroupMemberSearch('');
        setNewGroupOpen(false);
        setSelectedConversationId(res.conversation.id);
      }
    } catch (err: unknown) {
      setNewGroupError(err instanceof Error && err.message ? err.message : t('common.error'));
    } finally {
      setNewGroupSubmitting(false);
    }
  }, [
    auth.token,
    newGroupSubmitting,
    newGroupTitle,
    newGroupSelectedUsers,
    t,
    upsertChatConversation,
  ]);

  const handleStartDirectChat = useCallback(
    async (user: IChatUserDirectory | IChatParticipant) => {
      if (!auth.token || !user.id) {
        return;
      }
      setListError(null);
      try {
        const res = await openDirectChat({ recipientUserId: user.id }, auth.token);
        if (res.conversation.id) {
          upsertChatConversation(res.conversation);
          setSearchQuery('');
          setSearchUsers([]);
          setChatInfoOpen(false);
          setAddMembersOpen(false);
          setSelectedConversationId(res.conversation.id);
        }
      } catch (err: unknown) {
        setListError(
          err instanceof Error && err.message ? err.message : t('chat.startDirectError'),
        );
      }
    },
    [auth.token, upsertChatConversation, t],
  );

  const handleOpenMemberCv = useCallback(
    (username: string) => {
      const clean = username.trim();
      if (!clean) {
        return;
      }
      openExternalUrl(`${PUBLIC_WEB_ORIGIN}/${encodeURIComponent(clean)}`);
    },
    [openExternalUrl],
  );

  const handleToggleAddMember = useCallback(
    (user: IChatUserDirectory) => {
      setAddMembersError(null);
      setSelectedAddUsers((prev) => {
        if (prev.some((item) => item.id === user.id)) {
          return prev.filter((item) => item.id !== user.id);
        }
        if (prev.length >= remainingGroupSlots) {
          setAddMembersError(t('chat.maxMembersReached', { max: MAX_GROUP_MEMBERS }));
          return prev;
        }
        return [...prev, user];
      });
    },
    [remainingGroupSlots, t],
  );

  const handleRemoveSelectedAddMember = useCallback((userId: string) => {
    setAddMembersError(null);
    setSelectedAddUsers((prev) => prev.filter((item) => item.id !== userId));
  }, []);

  const handleSubmitAddMembers = useCallback(async () => {
    if (!auth.token || !selectedConversationId || selectedAddUsers.length === 0 || addingMembers) {
      return;
    }
    if (selectedAddUsers.length > remainingGroupSlots) {
      setAddMembersError(t('chat.maxMembersReached', { max: MAX_GROUP_MEMBERS }));
      return;
    }

    const memberIds = selectedAddUsers.map((u) => u.id);
    setAddingMembers(true);
    setAddMembersError(null);
    try {
      const res = await addGroupMembers(selectedConversationId, memberIds, auth.token);
      if (res.conversation.id) {
        upsertChatConversation(res.conversation);
      }
      setSelectedAddUsers([]);
      setAddMemberSearch('');
      setAddMembersOpen(false);
      showMemberFeedback(t('chat.addedMembersSuccess', { count: memberIds.length }));
    } catch (err: unknown) {
      setAddMembersError(
        err instanceof Error && err.message ? err.message : t('chat.addMembersError'),
      );
    } finally {
      setAddingMembers(false);
    }
  }, [
    auth.token,
    selectedConversationId,
    selectedAddUsers,
    addingMembers,
    remainingGroupSlots,
    upsertChatConversation,
    showMemberFeedback,
    t,
  ]);

  const handleRefreshMessages = useCallback(() => {
    if (messagesLoading) {
      return;
    }
    setMessagesReloadTick((prev) => prev + 1);
  }, [messagesLoading]);

  const handleRefreshConversations = useCallback(() => {
    if (chatLoading) {
      return;
    }
    setListError(null);
    void refreshChatConversations();
  }, [chatLoading, refreshChatConversations]);

  const handleSendMessage = useCallback(
    async (overrideText?: string) => {
      const targetConversationId = selectedConversationIdRef.current;
      if (!auth.token || !targetConversationId || sendingRef.current.has(targetConversationId)) {
        return;
      }
      const rawDraft =
        typeof overrideText === 'string' ? overrideText : messageDraftRef.current;
      const trimmed = rawDraft.trim();
      if (!trimmed) {
        return;
      }
      const activeQuote = replyingToRef.current;

      sendingRef.current.add(targetConversationId);
      setSendingByConversation((prev) =>
        prev[targetConversationId] ? prev : { ...prev, [targetConversationId]: true },
      );
      setSendError(null);

      // Optimistically insert text message with preserved replyTo preview so sent replies render immediately
      const optimisticSeq = ++optimisticTextSeqRef.current;
      const optimisticId = `${OPTIMISTIC_TEXT_ID_PREFIX}${Date.now()}-${optimisticSeq}`;
      const selfUserId = auth.userId || auth.user?.id || '';
      const selfMember = selfUserId
        ? activeConversationRef.current?.members.find((m) => m.id === selfUserId)
        : undefined;
      const optimisticMessage: IChatMessage = {
        id: optimisticId,
        conversationId: targetConversationId,
        sender: {
          id: selfUserId,
          username: selfMember?.username || auth.user?.username || '',
          fullName:
            selfMember?.fullName || auth.user?.fullName || auth.user?.username || '',
          avatarUrl: selfMember?.avatarUrl || auth.user?.avatarImageUrl || '',
          ...(typeof selfMember?.nickname === 'string' && selfMember.nickname.trim()
            ? { nickname: selfMember.nickname.trim() }
            : {}),
        },
        content: trimmed,
        sharedPost: null,
        attachments: [],
        reactions: [],
        ...(activeQuote ? { replyToMessageId: activeQuote.id, replyTo: activeQuote } : {}),
        createdAt: new Date().toISOString(),
      };

      appendChatMessage(targetConversationId, optimisticMessage);
      if (selectedConversationIdRef.current === targetConversationId) {
        if (activeQuote && replyingToRef.current?.id === activeQuote.id) {
          replyingToRef.current = null;
          setReplyingTo(null);
        }
        scrollMessagesToBottom({ force: true, smooth: false });
      }

      try {
        const res = await sendChatMessage(
          targetConversationId,
          {
            content: trimmed,
            ...(activeQuote ? { replyToMessageId: activeQuote.id } : {}),
          },
          auth.token,
        );
        if (!res.message.id) {
          throw new Error(t('chat.sendError'));
        }
        const hydratedMessage: IChatMessage =
          activeQuote && !res.message.replyTo
            ? {
                ...res.message,
                replyToMessageId: res.message.replyToMessageId || activeQuote.id,
                replyTo: activeQuote,
              }
            : res.message;
        replaceOptimisticChatMessage(targetConversationId, optimisticId, hydratedMessage);
        if (res.conversation.id) {
          upsertChatConversation(res.conversation);
        }
        if (selectedConversationIdRef.current === targetConversationId) {
          if (
            messageDraftRef.current === rawDraft ||
            messageDraftRef.current.trim() === trimmed
          ) {
            messageDraftRef.current = '';
            setMessageDraft('');
            const keepTrayOpen =
              emojiPickerOpenRef.current && !reactionPickerMessageIdRef.current;
            resetComposerSelection(keepTrayOpen);
          }
          scrollMessagesToBottom({ force: true, smooth: false });
        }
      } catch (err: unknown) {
        removeChatMessage(targetConversationId, optimisticId);
        if (selectedConversationIdRef.current === targetConversationId) {
          if (activeQuote && !replyingToRef.current) {
            replyingToRef.current = activeQuote;
            setReplyingTo(activeQuote);
          }
          setSendError(err instanceof Error && err.message ? err.message : t('chat.sendError'));
        }
      } finally {
        sendingRef.current.delete(targetConversationId);
        setSendingByConversation((prev) => {
          if (!prev[targetConversationId]) {
            return prev;
          }
          const next = { ...prev };
          delete next[targetConversationId];
          return next;
        });
      }
    },
    [
      auth.token,
      auth.userId,
      auth.user,
      appendChatMessage,
      replaceOptimisticChatMessage,
      removeChatMessage,
      upsertChatConversation,
      scrollMessagesToBottom,
      resetComposerSelection,
      t,
    ],
  );

  const handleOpenSharedPost = useCallback(
    (sharedPost: ISharedPostPreview) => {
      const target = sharedPost.slug || sharedPost.id;
      if (target) {
        setChatInfoOpen(false);
        openPost(target);
      }
    },
    [openPost],
  );

  const handlePickAndUploadAttachment = useCallback(
    async (mode: 'media' | 'file' = 'file') => {
      const targetConversationId = selectedConversationIdRef.current;
      if (!auth.token || !targetConversationId || uploadingRef.current.has(targetConversationId)) {
        return;
      }

      const rawDraft = messageDraftRef.current;
      const caption = rawDraft.trim();
      const activeQuote = replyingToRef.current;
      const accept = mode === 'media' ? 'image/*,video/*' : '*/*';

      uploadingRef.current.add(targetConversationId);
      setUploadingByConversation((prev) =>
        prev[targetConversationId] ? prev : { ...prev, [targetConversationId]: true },
      );
      setAttachmentError(null);
      setSendError(null);

      try {
        const apiBase = getEffectiveApiBaseUrl();
        const uploadUrl = `${apiBase}${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(targetConversationId)}/attachments`;
        const extraFields: Record<string, string> = {};
        if (caption) {
          extraFields.content = caption;
        }
        if (activeQuote?.id) {
          extraFields.replyToMessageId = activeQuote.id;
        }

        const result = await pickAndUploadFile({
          uploadUrl,
          token: auth.token,
          fieldName: 'file',
          accept,
          maxSizeBytes: MAX_CHAT_ATTACHMENT_BYTES,
          ...(Object.keys(extraFields).length > 0 ? { extraFields } : {}),
        });

        if (result.cancelled) {
          return;
        }

        if (!result.ok) {
          if (selectedConversationIdRef.current === targetConversationId) {
            const bodyObj =
              result.body && typeof result.body === 'object'
                ? (result.body as Record<string, unknown>)
                : null;
            const serverErr =
              (typeof bodyObj?.message === 'string' && bodyObj.message.trim()) ||
              (typeof bodyObj?.error === 'string' && bodyObj.error.trim()) ||
              '';
            const mappedError =
              result.error === 'file_too_large'
                ? t('chat.attachmentTooLarge')
                : result.error === 'total_too_large'
                  ? t('chat.attachmentTotalTooLarge')
                  : result.error === 'empty_file'
                    ? t('chat.attachmentEmptyError')
                    : result.error === 'bridge_unavailable'
                      ? t('chat.attachmentUnsupported')
                      : serverErr || t('chat.attachmentUploadError');
            setAttachmentError(mappedError);
          }
          return;
        }

        const bodyObj =
          result.body && typeof result.body === 'object'
            ? (result.body as Record<string, unknown>)
            : null;
        const rawMessage =
          bodyObj?.message && typeof bodyObj.message === 'object'
            ? (bodyObj.message as Partial<IChatMessage>)
            : null;
        const rawConversation =
          bodyObj?.conversation && typeof bodyObj.conversation === 'object'
            ? (bodyObj.conversation as Partial<IChatConversation>)
            : null;
        const topLevelAttachments = Array.isArray(bodyObj?.attachments)
          ? bodyObj.attachments
              .map((item) => normalizeChatAttachment(item as Partial<IChatAttachment>))
              .filter((item): item is IChatAttachment => item !== null)
          : [];

        if (rawMessage) {
          const normalizedMsg = normalizeChatMessage({
            ...rawMessage,
            ...(topLevelAttachments.length > 0 &&
            (!Array.isArray(rawMessage.attachments) || rawMessage.attachments.length === 0)
              ? { attachments: topLevelAttachments }
              : {}),
          });
          if (normalizedMsg.id) {
            const hydratedMsg: IChatMessage =
              activeQuote && !normalizedMsg.replyTo
                ? {
                    ...normalizedMsg,
                    replyToMessageId: normalizedMsg.replyToMessageId || activeQuote.id,
                    replyTo: activeQuote,
                  }
                : normalizedMsg;
            appendChatMessage(targetConversationId, hydratedMsg);
          }
        }

        if (rawConversation) {
          const normalizedConv = normalizeChatConversation(rawConversation);
          if (normalizedConv.id) {
            upsertChatConversation(normalizedConv);
          }
        }

        if (selectedConversationIdRef.current === targetConversationId) {
          if (
            caption &&
            (messageDraftRef.current === rawDraft || messageDraftRef.current.trim() === caption)
          ) {
            messageDraftRef.current = '';
            setMessageDraft('');
            resetComposerSelection(false);
          }
          if (activeQuote && replyingToRef.current?.id === activeQuote.id) {
            replyingToRef.current = null;
            setReplyingTo(null);
          }
          scrollMessagesToBottom({ force: true, smooth: false });
        }
      } catch (err: unknown) {
        if (selectedConversationIdRef.current === targetConversationId) {
          setAttachmentError(
            err instanceof Error && err.message ? err.message : t('chat.attachmentUploadError'),
          );
        }
      } finally {
        uploadingRef.current.delete(targetConversationId);
        setUploadingByConversation((prev) => {
          if (!prev[targetConversationId]) {
            return prev;
          }
          const next = { ...prev };
          delete next[targetConversationId];
          return next;
        });
      }
    },
    [
      auth.token,
      appendChatMessage,
      upsertChatConversation,
      scrollMessagesToBottom,
      resetComposerSelection,
      t,
    ],
  );

  const handleDownloadAttachment = useCallback(
    async (att: IChatAttachment) => {
      if (!att.downloadUrl) {
        return;
      }
      setAttachmentError(null);
      const resolvedUrl = resolveChatAttachmentUrl(att.downloadUrl, null);
      if (!resolvedUrl) {
        setAttachmentError(t('chat.attachmentDownloadError'));
        return;
      }
      const res = await downloadFile({
        url: resolvedUrl,
        filename: att.fileName,
        mimeType: att.mimeType,
        token: auth.token ?? undefined,
      });
      if (!res.ok) {
        setAttachmentError(t('chat.attachmentDownloadError'));
      }
    },
    [auth.token, t],
  );

  const handleOpenMediaViewer = useCallback(
    async (gallery: IChatAttachment[], activeId: string) => {
      setAttachmentError(null);
      const items: MediaViewerItem[] = [];
      let initialIndex = 0;

      for (const att of gallery) {
        const isVideo = isChatVideoAttachment(att);
        const isImage = !isVideo && isChatImageAttachment(att);
        if (!isVideo && !isImage) {
          continue;
        }
        const inlineUrl = resolveChatAttachmentUrl(att.downloadUrl, auth.token, { inline: true });
        const downloadUrl = resolveChatAttachmentUrl(att.downloadUrl, null);
        if (!inlineUrl || !downloadUrl) {
          continue;
        }
        if (att.id === activeId) {
          initialIndex = items.length;
        }
        items.push({
          id: att.id,
          kind: isVideo ? 'video' : 'image',
          inlineUrl,
          downloadUrl,
          fileName: att.fileName,
          mimeType: att.mimeType,
          sizeBytes: att.sizeBytes,
          ...(auth.token ? { token: auth.token } : {}),
        });
      }

      if (items.length === 0) {
        setAttachmentError(t('chat.mediaViewerError'));
        return;
      }

      const res = await openMediaViewer({
        items,
        initialIndex,
        locale,
      });
      if (!res.ok) {
        setAttachmentError(t('chat.mediaViewerError'));
      }
    },
    [auth.token, locale, t],
  );

  const handleToggleReaction = useCallback(
    async (messageId: string, emoji: string) => {
      const targetConversationId = selectedConversationIdRef.current;
      const cleanEmoji = emoji.trim();
      if (
        !auth.token ||
        !targetConversationId ||
        !messageId ||
        !cleanEmoji ||
        isOptimisticChatMessageId(messageId)
      ) {
        return;
      }
      const pendingKey = `${messageId}:${cleanEmoji}`;
      if (reactionInFlightRef.current.has(pendingKey)) {
        return;
      }

      setQuickReactMessageId(null);
      setSendError(null);

      const currentList = chatMessagesByConversation[targetConversationId] ?? [];
      const targetMsg = currentList.find((m) => m.id === messageId);
      const previousReactions = targetMsg?.reactions ?? [];
      const optimisticReactions = applyOptimisticReactionToggle(
        previousReactions,
        cleanEmoji,
        auth.userId,
      );

      updateChatMessageReactions(targetConversationId, messageId, optimisticReactions);
      setRecentEmojis(recordRecentEmoji(cleanEmoji));

      reactionInFlightRef.current.add(pendingKey);
      try {
        const res = await toggleChatMessageReaction(messageId, cleanEmoji, auth.token);
        updateChatMessageReactions(
          res.conversationId || targetConversationId,
          res.messageId || messageId,
          res.reactions,
        );
      } catch {
        updateChatMessageReactions(targetConversationId, messageId, previousReactions);
        if (selectedConversationIdRef.current === targetConversationId) {
          setSendError(t('chat.reactionError'));
        }
      } finally {
        reactionInFlightRef.current.delete(pendingKey);
      }
    },
    [auth.token, auth.userId, chatMessagesByConversation, updateChatMessageReactions, t],
  );

  const handleToggleComposerEmojiPicker = useCallback(() => {
    setMoreMenuOpen(false);
    setQuickReactMessageId(null);
    const wasComposerTrayOpen =
      emojiPickerOpenRef.current && !reactionPickerMessageIdRef.current;
    reactionPickerMessageIdRef.current = null;
    setReactionPickerMessageId(null);
    const currentDraft = messageDraftRef.current;
    const caret = getEffectiveComposerSelection(currentDraft);
    if (wasComposerTrayOpen) {
      emojiPickerOpenRef.current = false;
      setEmojiPickerOpen(false);
      setComposerFocused(true);
      setComposerActionsCollapsed(true);
      setComposerSelection(caret);
      setComposerSelectionVersion((v) => v + 1);
      setInputCaretMode({
        selector: '#chat-message-input',
        inputMode: 'text',
        keepFocus: true,
        reopenKeyboard: true,
        preserveExistingSelection: false,
        value: currentDraft,
        selectionStart: caret.start,
        selectionEnd: caret.end,
      });
      return;
    }
    const recents = getRecentEmojis();
    setRecentEmojis(recents);
    setRecentStickerKeys(getRecentStickerKeys());
    setEmojiCategory(recents.length > 0 ? 'recent' : 'smileys');
    emojiPickerOpenRef.current = true;
    setComposerFocused(true);
    setComposerActionsCollapsed(true);
    setComposerSelection(caret);
    setComposerSelectionVersion((v) => v + 1);
    dismissSoftKeyboard('#chat-message-input', {
      keepCaretFocus: true,
      value: currentDraft,
      selectionStart: caret.start,
      selectionEnd: caret.end,
    });
    setEmojiPickerOpen(true);
    isAtBottomRef.current = true;
    scheduleKeyboardPinToBottom();
  }, [getEffectiveComposerSelection, scheduleKeyboardPinToBottom]);

  const handleSelectPickerTab = useCallback(
    (nextTab: 'emoji' | 'sticker') => {
      setPickerTab(nextTab);
      if (emojiPickerOpenRef.current && !reactionPickerMessageIdRef.current) {
        const currentDraft = messageDraftRef.current;
        const caret = getEffectiveComposerSelection(currentDraft);
        setComposerFocused(true);
        setComposerActionsCollapsed(true);
        setInputCaretMode({
          selector: '#chat-message-input',
          inputMode: 'none',
          keepFocus: true,
          dismissSoftKeyboard: false,
          value: currentDraft,
          selectionStart: caret.start,
          selectionEnd: caret.end,
        });
      }
    },
    [getEffectiveComposerSelection],
  );

  const handleOpenReactionEmojiPicker = useCallback((messageId: string) => {
    const recents = getRecentEmojis();
    setRecentEmojis(recents);
    setEmojiCategory(recents.length > 0 ? 'recent' : 'smileys');
    setPickerTab('emoji');
    setMoreMenuOpen(false);
    setQuickReactMessageId(null);
    reactionPickerMessageIdRef.current = messageId;
    emojiPickerOpenRef.current = true;
    setInputCaretMode({
      selector: '#chat-message-input',
      inputMode: 'text',
      keepFocus: false,
    });
    dismissSoftKeyboard('#chat-message-input');
    setReactionPickerMessageId(messageId);
    setEmojiPickerOpen(true);
  }, []);

  const handleSendSticker = useCallback(
    async (sticker: IChatSticker) => {
      const targetConversationId = selectedConversationIdRef.current;
      if (!auth.token || !targetConversationId || !sticker.packId || !sticker.id) {
        return;
      }
      const remaining = stickerCooldownUntilRef.current - Date.now();
      if (remaining > 0) {
        const secs = (Math.ceil(remaining / 100) / 10).toFixed(1);
        showStickerFeedback(t('chat.stickerCooldownNotice', { seconds: secs }));
        return;
      }

      // Auto-close the sticker/emoji sheet synchronously before firing the network request
      const activeQuote = replyingToRef.current;
      emojiPickerOpenRef.current = false;
      reactionPickerMessageIdRef.current = null;
      setEmojiPickerOpen(false);
      setReactionPickerMessageId(null);
      setInputCaretMode({
        selector: '#chat-message-input',
        inputMode: 'text',
        keepFocus: false,
      });
      setComposerFocused(false);
      if (messageDraftRef.current.trim().length === 0) {
        setComposerActionsCollapsed(false);
      }
      setSendError(null);
      setStickerFeedback(null);
      if (activeQuote && replyingToRef.current?.id === activeQuote.id) {
        replyingToRef.current = null;
        setReplyingTo(null);
      }
      startStickerCooldown(STICKER_COOLDOWN_MS);

      // Instant optimistic sticker insert (0ms perceived latency)
      const optimisticSeq = ++optimisticStickerSeqRef.current;
      const optimisticId = `${OPTIMISTIC_STICKER_ID_PREFIX}${Date.now()}-${optimisticSeq}`;
      const selfUserId = auth.userId || auth.user?.id || '';
      const selfMember = selfUserId
        ? activeConversation?.members.find((m) => m.id === selfUserId)
        : undefined;
      const optimisticMessage: IChatMessage = {
        id: optimisticId,
        conversationId: targetConversationId,
        sender: {
          id: selfUserId,
          username: selfMember?.username || auth.user?.username || '',
          fullName:
            selfMember?.fullName || auth.user?.fullName || auth.user?.username || '',
          avatarUrl: selfMember?.avatarUrl || auth.user?.avatarImageUrl || '',
        },
        content: '',
        sharedPost: null,
        sticker,
        attachments: [],
        reactions: [],
        ...(activeQuote ? { replyToMessageId: activeQuote.id, replyTo: activeQuote } : {}),
        createdAt: new Date().toISOString(),
      };

      appendChatMessage(targetConversationId, optimisticMessage);
      setRecentStickerKeys(recordRecentSticker(sticker.packId, sticker.id));
      scrollMessagesToBottom({ force: true, smooth: false });

      try {
        const res = await sendChatMessage(
          targetConversationId,
          {
            stickerPackId: sticker.packId,
            stickerId: sticker.id,
            ...(activeQuote ? { replyToMessageId: activeQuote.id } : {}),
          },
          auth.token,
        );
        if (!res.message.id) {
          throw new Error(t('chat.stickerSendError'));
        }
        const hydratedMessage: IChatMessage =
          activeQuote && !res.message.replyTo
            ? {
                ...res.message,
                replyToMessageId: res.message.replyToMessageId || activeQuote.id,
                replyTo: activeQuote,
              }
            : res.message;
        replaceOptimisticChatMessage(targetConversationId, optimisticId, hydratedMessage);
        if (res.conversation.id) {
          upsertChatConversation(res.conversation);
        }
      } catch (err: unknown) {
        removeChatMessage(targetConversationId, optimisticId);
        if (selectedConversationIdRef.current === targetConversationId) {
          if (activeQuote && !replyingToRef.current) {
            replyingToRef.current = activeQuote;
            setReplyingTo(activeQuote);
          }
          if (
            err instanceof ApiError &&
            (err.status === 429 || err.code === 'STICKER_RATE_LIMITED')
          ) {
            const retryMs = err.retryAfterMs ?? STICKER_COOLDOWN_MS;
            startStickerCooldown(retryMs);
            const rateLimitedMessage = t('chat.stickerRateLimited');
            setSendError(rateLimitedMessage);
            showStickerFeedback(rateLimitedMessage);
          } else {
            const errorMessage =
              err instanceof Error && err.message ? err.message : t('chat.stickerSendError');
            setSendError(errorMessage);
            showStickerFeedback(errorMessage);
          }
        }
      }
    },
    [
      auth.token,
      auth.userId,
      auth.user,
      appendChatMessage,
      replaceOptimisticChatMessage,
      removeChatMessage,
      upsertChatConversation,
      scrollMessagesToBottom,
      showStickerFeedback,
      startStickerCooldown,
      t,
    ],
  );

  const handleSelectEmoji = useCallback(
    (emoji: string) => {
      const updatedRecent = recordRecentEmoji(emoji);
      setRecentEmojis(updatedRecent);
      if (reactionPickerMessageIdRef.current) {
        const targetId = reactionPickerMessageIdRef.current;
        emojiPickerOpenRef.current = false;
        reactionPickerMessageIdRef.current = null;
        setEmojiPickerOpen(false);
        setReactionPickerMessageId(null);
        void handleToggleReaction(targetId, emoji);
        return;
      }
      const currentDraft = messageDraftRef.current;
      const currentSelection = getEffectiveComposerSelection(currentDraft);
      const { nextValue, nextCaret } = insertTextAtCaret(currentDraft, emoji, currentSelection);
      const nextSelection: CaretSelection = { start: nextCaret, end: nextCaret };
      composerSelectionRef.current = nextSelection;
      composerSelectionKnownRef.current = true;
      setComposerSelection(nextSelection);
      setComposerSelectionVersion((v) => v + 1);
      setComposerFocused(true);
      setComposerActionsCollapsed(true);
      handleDraftChange(nextValue);
      const keepTrayFocusMode =
        emojiPickerOpenRef.current && !reactionPickerMessageIdRef.current;
      syncInputCaret({
        selector: '#chat-message-input',
        value: nextValue,
        selectionStart: nextCaret,
        selectionEnd: nextCaret,
        inputMode: keepTrayFocusMode ? 'none' : 'text',
        keepFocus: true,
        scrollToCaret: true,
      });
    },
    [getEffectiveComposerSelection, handleDraftChange, handleToggleReaction],
  );

  const handleOpenNativeBubble = useCallback(
    async (conversationId: string) => {
      if (!chatBubble || !conversationId) {
        return;
      }
      const alreadyActive = chatBubble.activeBubbleIds.includes(conversationId);
      const willReplaceOldest =
        !alreadyActive && chatBubble.activeBubbleIds.length >= chatBubble.maxActiveBubbles;
      const result = await chatBubble.openNativeBubble(conversationId);
      if (result === 'opened') {
        if (!isBubbleMode) {
          closeChatInfoSheet();
          setSelectedConversationId(null);
        }
        showBubbleFeedback(
          willReplaceOldest
            ? t('chatBubble.openBubbleReplacedOldest')
            : t('chatBubble.openBubbleSuccess'),
        );
      } else if (result === 'needs_notification_permission') {
        showBubbleFeedback(t('chatBubble.openBubbleNeedsNotification'));
      } else if (result === 'needs_bubble_setting') {
        showBubbleFeedback(t('chatBubble.openBubbleNeedsSetting'));
      }
    },
    [chatBubble, closeChatInfoSheet, isBubbleMode, showBubbleFeedback, t],
  );

  const handleCloseNativeBubble = useCallback(
    async (conversationId: string) => {
      if (!chatBubble || !conversationId) {
        return;
      }
      const closed = await chatBubble.dismissSystemBubble(conversationId);
      if (closed) {
        showBubbleFeedback(t('chatBubble.closeBubbleSuccess'));
      }
    },
    [chatBubble, showBubbleFeedback, t],
  );

  const handleUploadGroupAvatar = useCallback(async () => {
    const targetId = selectedConversationIdRef.current;
    if (!targetId || groupAvatarUploading || groupAvatarRemoving) {
      return;
    }
    setGroupAvatarUploading(true);
    setGroupAvatarError(null);
    try {
      const res = await uploadGroupAvatar(targetId);
      if (res.cancelled) {
        return;
      }
      if (!res.ok) {
        const mappedError =
          res.error === 'file_too_large'
            ? t('chat.groupAvatarTooLarge')
            : res.error === 'bridge_unavailable'
              ? t('chat.attachmentUnsupported')
              : res.error && res.error !== 'upload_failed' && res.error !== 'invalid_response'
                ? res.error
                : t('chat.groupAvatarError');
        setGroupAvatarError(mappedError);
        return;
      }
      showMemberFeedback(t('chat.groupAvatarUpdated'));
    } catch (err: unknown) {
      setGroupAvatarError(
        err instanceof Error && err.message ? err.message : t('chat.groupAvatarError'),
      );
    } finally {
      setGroupAvatarUploading(false);
    }
  }, [groupAvatarRemoving, groupAvatarUploading, showMemberFeedback, t, uploadGroupAvatar]);

  const handleRemoveGroupAvatar = useCallback(async () => {
    const targetId = selectedConversationIdRef.current;
    if (!targetId || groupAvatarUploading || groupAvatarRemoving) {
      return;
    }
    setGroupAvatarRemoving(true);
    setGroupAvatarError(null);
    try {
      await removeGroupAvatar(targetId);
      showMemberFeedback(t('chat.groupAvatarRemoved'));
    } catch (err: unknown) {
      setGroupAvatarError(
        err instanceof Error && err.message ? err.message : t('chat.groupAvatarError'),
      );
    } finally {
      setGroupAvatarRemoving(false);
    }
  }, [groupAvatarRemoving, groupAvatarUploading, removeGroupAvatar, showMemberFeedback, t]);

  const handleStartEditNickname = useCallback((member: IChatParticipant) => {
    setNicknameError(null);
    if (editingNicknameMemberId === member.id) {
      setEditingNicknameMemberId(null);
      setNicknameDraft('');
      return;
    }
    setEditingNicknameMemberId(member.id);
    setNicknameDraft(typeof member.nickname === 'string' ? member.nickname.trim() : '');
  }, [editingNicknameMemberId]);

  const handleSaveMemberNickname = useCallback(
    async (memberId: string, clear = false) => {
      const targetId = selectedConversationIdRef.current;
      if (!targetId || !memberId || nicknameSaving) {
        return;
      }
      const nextNick = clear ? null : nicknameDraft.trim();
      if (!clear && nextNick && nextNick.length > MAX_MEMBER_NICKNAME_LENGTH) {
        setNicknameError(t('chat.nicknameTooLong', { max: MAX_MEMBER_NICKNAME_LENGTH }));
        return;
      }
      setNicknameSaving(true);
      setNicknameError(null);
      try {
        await updateGroupMemberNickname(targetId, memberId, nextNick && nextNick.length > 0 ? nextNick : null);
        setEditingNicknameMemberId(null);
        setNicknameDraft('');
        showMemberFeedback(
          nextNick && nextNick.length > 0
            ? t('chat.nicknameSaved')
            : t('chat.nicknameCleared'),
        );
      } catch (err: unknown) {
        setNicknameError(
          err instanceof Error && err.message ? err.message : t('chat.nicknameSaveError'),
        );
      } finally {
        setNicknameSaving(false);
      }
    },
    [nicknameDraft, nicknameSaving, showMemberFeedback, t, updateGroupMemberNickname],
  );

  // Auth gate when logged out
  if (!auth.isLoggedIn) {
    return (
      <scroll-view className="screen-scroll" scroll-orientation="vertical">
        <view className="screen-container chat-auth-gate">
          <view className="card-surface chat-auth-card">
            <text className="section-heading">{t('chat.title')}</text>
            <text className="muted-text">{t('chat.loginRequired')}</text>
            <view
              className="btn-primary chat-auth-btn"
              accessibility-element
              accessibility-label={t('chat.signInAction')}
              bindtap={() => navigateAuth('login')}
            >
              <text className="btn-primary-text">{t('chat.signInAction')}</text>
            </view>
          </view>
        </view>
      </scroll-view>
    );
  }

  // Active Thread View
  if (selectedConversationId) {
    const targetConvId = activeConversation?.id ?? selectedConversationId;
    const supportsNativeBubble = Boolean(
      chatBubble && chatBubble.nativeBubbleStatus.bubblesSupported,
    );
    const showBubbleOrb = !isBubbleMode && supportsNativeBubble;
    const convDisplay = activeConversation
      ? resolveConversationDisplay(activeConversation, t)
      : { title: t('chat.title'), avatarUrl: '', initials: 'CH', subtitle: '' };
    const isGroup = activeConversation?.kind === 'group';
    const peerUser = activeConversation?.peerUser ?? null;
    const membersList = activeConversation?.members ?? [];
    const peerPresence = !isGroup && peerUser ? resolveUserPresence(peerUser, presenceByUserId) : null;
    const isPeerOnline = Boolean(peerPresence?.isOnline);
    const onlineGroupMemberCount = isGroup
      ? membersList.filter((m) => resolveUserPresence(m, presenceByUserId).isOnline).length
      : 0;
    const directPresenceSubtitle = peerPresence
      ? peerPresence.isOnline
        ? t('chat.onlineNow')
        : peerPresence.lastSeenAt
          ? formatLastSeenLabel(peerPresence.lastSeenAt, t, locale) || convDisplay.subtitle
          : convDisplay.subtitle
      : convDisplay.subtitle;
    const headerSubtitle = isGroup
      ? onlineGroupMemberCount > 0
        ? t('chat.membersOnlineCount', {
            total: effectiveGroupMemberCount,
            online: onlineGroupMemberCount,
          })
        : t('chat.membersCount', { count: effectiveGroupMemberCount })
      : directPresenceSubtitle;
    const showHeaderOnlineDot = isGroup ? onlineGroupMemberCount > 0 : isPeerOnline;
    const resolvedHeaderAvatar = resolveMediaUrl(convDisplay.avatarUrl);
    const headerAvatarKey = `thread-header-${selectedConversationId}-${resolvedHeaderAvatar}`;
    const isCurrentConvBubbleActive = Boolean(
      targetConvId && chatBubble?.activeBubbleIds.includes(targetConvId),
    );
    const conversationActiveCall = targetConvId
      ? (callCtx?.activeCallsByConversation[targetConvId] ?? null)
      : null;
    const isConversationCallLive = Boolean(
      conversationActiveCall &&
        (conversationActiveCall.status === 'ringing' ||
          conversationActiveCall.status === 'active'),
    );
    const isJoinedThisCall = Boolean(
      conversationActiveCall && callCtx?.activeCall?.id === conversationActiveCall.id,
    );
    const callErrorMessage = !chatInfoOpen ? (callCtx?.callError ?? null) : null;
    const hasDraft = messageDraft.trim().length > 0;
    const isSendActive = hasDraft && !sendingMessage;
    const isReactionMode = Boolean(reactionPickerMessageId);
    const effectiveTab: 'emoji' | 'sticker' = isReactionMode ? 'emoji' : pickerTab;
    const activePack =
      stickerPacks.find((pack) => pack.id === activeStickerPackId) ?? stickerPacks[0] ?? null;
    const recentStickers = resolveRecentStickers(stickerPacks, recentStickerKeys);
    const isStickerCoolingDown = stickerCooldownRemainingMs > 0;
    const cooldownSecondsText = (
      Math.max(1, Math.ceil(stickerCooldownRemainingMs / 100)) / 10
    ).toFixed(1);
    const inlineTrayHeightPx = clampKeyboardTrayHeight(
      measuredKeyboardHeightDp > 0 ? measuredKeyboardHeightDp : null,
      maxThreadViewportHeightRef.current || threadViewportHeightPx || null,
    );
    const threadShellStyle = `--cnc-keyboard-height:${inlineTrayHeightPx}px;`;
    const inlineTrayStyle = emojiPickerOpen
      ? `height:calc(${inlineTrayHeightPx}px + max(var(--safe-bottom, 0px), env(safe-area-inset-bottom, 0px)));--cnc-keyboard-height:${inlineTrayHeightPx}px;`
      : 'height:0px;';
    const messagesListClass = [
      'chat-messages-list',
      !chatConnected ? 'chat-messages-list--offline' : '',
      isConversationCallLive ? 'chat-messages-list--has-call-banner' : '',
      messagesError ? 'chat-messages-list--has-error' : '',
      sendError ? 'chat-messages-list--has-send-error' : '',
      uploadingAttachment || attachmentError ? 'chat-messages-list--has-attachment' : '',
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <view
        className="chat-thread-shell"
        style={threadShellStyle}
        bindlayoutchange={handleThreadLayoutChange}
        bindmousemove={(evt: MessagePressEventLike) => moveAnyActiveLongPress(evt)}
        bindtouchmove={(evt: MessagePressEventLike) => {
          moveAnyActiveLongPress(evt);
          moveActiveSwipe(evt);
        }}
        bindmouseup={() => clearLongPressTimer(false)}
        bindtouchend={() => {
          clearLongPressTimer(false);
          endActiveSwipe(false);
        }}
        bindtouchcancel={() => {
          clearLongPressTimer(true);
          endActiveSwipe(true);
        }}
      >
        <view className="chat-thread-header">
          <view className="chat-scroll-fade-top" />
          <view className="chat-thread-header-row">
            {isBubbleMode ? (
              <view
                className="chat-header-orb chat-bubble-open-app-btn"
                accessibility-element={true}
                accessibility-label={t('chatBubble.openInMainApp')}
                accessibility-traits="button"
                bindtap={() => {
                  if (targetConvId) {
                    void chatBubble?.openConversationInMainApp(targetConvId);
                  }
                }}
              >
                <NavIcon name="expand" size={19} color={primaryIconColor} />
              </view>
            ) : (
              <view
                className="chat-header-orb chat-back-btn chat-thread-back"
                accessibility-element={true}
                accessibility-label={t('chat.backToList')}
                accessibility-traits="button"
                bindtap={() => {
                  setSelectedConversationId(null);
                  clearChatRouteConversation();
                  closeChatInfoSheet();
                }}
              >
                <NavIcon name="back" size={20} color={primaryIconColor} />
              </view>
            )}

            <view
              className="chat-header-pill chat-header-pill--call-layout chat-thread-identity"
              accessibility-element={true}
              accessibility-label={convDisplay.title}
              accessibility-traits="button"
              bindtap={handleOpenChatInfo}
            >
              <view className="chat-avatar-wrap">
                {resolvedHeaderAvatar && !failedImages[headerAvatarKey] ? (
                  <image
                    className="chat-avatar chat-avatar--header"
                    src={resolvedHeaderAvatar}
                    mode="aspectFill"
                    binderror={() => handleImageError(headerAvatarKey)}
                  />
                ) : (
                  <view
                    className={
                      isGroup
                        ? 'chat-avatar chat-avatar--header chat-avatar--group'
                        : 'chat-avatar chat-avatar--header chat-avatar--fallback'
                    }
                  >
                    <text className="chat-avatar-text chat-avatar-text--header">
                      {convDisplay.initials}
                    </text>
                  </view>
                )}
                {!isGroup && isPeerOnline && (
                  <view
                    className="chat-online-dot chat-online-dot--header"
                    accessibility-label={t('chat.onlineA11y')}
                  />
                )}
              </view>

              <view className="chat-thread-title-wrap">
                <text className="chat-thread-title" text-maxline="1">
                  {convDisplay.title}
                </text>
                {!!headerSubtitle && (
                  <view className="chat-thread-subtitle-row">
                    {showHeaderOnlineDot && <view className="chat-presence-inline-dot" />}
                    <text
                      className={
                        !isGroup && isPeerOnline
                          ? 'chat-thread-subtitle chat-thread-subtitle--online'
                          : 'chat-thread-subtitle'
                      }
                      text-maxline="1"
                    >
                      {headerSubtitle}
                    </text>
                  </view>
                )}
              </view>
            </view>

            <view className="chat-thread-header-actions">
              <view className="chat-header-call-capsule">
                <view
                  className={
                    callCtx?.callBusy
                      ? 'chat-header-call-btn chat-thread-call-audio-btn chat-header-call-btn--disabled'
                      : 'chat-header-call-btn chat-thread-call-audio-btn'
                  }
                  accessibility-element={true}
                  accessibility-label={t('call.audioCall')}
                  accessibility-traits="button"
                  bindtap={() => {
                    if (targetConvId) {
                      setMoreMenuOpen(false);
                      void callCtx?.startCall(targetConvId, 'audio');
                    }
                  }}
                >
                  <NavIcon name="phone" size={17} color={primaryIconColor} />
                </view>

                <view className="chat-header-call-divider" />

                <view
                  className={
                    callCtx?.callBusy
                      ? 'chat-header-call-btn chat-thread-call-video-btn chat-header-call-btn--disabled'
                      : 'chat-header-call-btn chat-thread-call-video-btn'
                  }
                  accessibility-element={true}
                  accessibility-label={t('call.videoCall')}
                  accessibility-traits="button"
                  bindtap={() => {
                    if (targetConvId) {
                      setMoreMenuOpen(false);
                      void callCtx?.startCall(targetConvId, 'video');
                    }
                  }}
                >
                  <NavIcon name="video" size={17} color={primaryIconColor} />
                </view>
              </view>

              {isBubbleMode ? (
                <view
                  className="chat-header-orb chat-header-icon-btn chat-bubble-close-btn"
                  accessibility-element={true}
                  accessibility-label={t('chatBubble.closeWindow')}
                  accessibility-traits="button"
                  bindtap={() => {
                    void chatBubble?.closeSystemBubbleWindow();
                  }}
                >
                  <NavIcon name="close" size={18} color={primaryIconColor} />
                </view>
              ) : (
                <view
                  className={
                    moreMenuOpen
                      ? 'chat-header-orb chat-header-icon-btn chat-thread-more-btn chat-header-icon-btn--active'
                      : 'chat-header-orb chat-header-icon-btn chat-thread-more-btn'
                  }
                  accessibility-element={true}
                  accessibility-label={t('chat.moreOptions')}
                  accessibility-traits="button"
                  bindtap={() => {
                    setMoreMenuOpen((prev) => !prev);
                  }}
                >
                  <NavIcon
                    name="more-horizontal"
                    size={18}
                    color={moreMenuOpen ? selectedPillIconColor : primaryIconColor}
                  />
                </view>
              )}
            </view>
          </view>

          {isConversationCallLive && conversationActiveCall && (
            <view className="chat-active-call-banner">
              <view className="chat-active-call-banner-lead">
                <view className="chat-active-call-dot" />
                <NavIcon
                  name={conversationActiveCall.callType === 'video' ? 'video' : 'phone'}
                  size={15}
                  color="var(--success-ink)"
                />
                <view className="chat-active-call-meta">
                  <text className="chat-active-call-title" text-maxline="1">
                    {t(
                      conversationActiveCall.callType === 'video'
                        ? 'call.ongoingVideo'
                        : 'call.ongoingAudio',
                    )}
                  </text>
                  {conversationActiveCall.activeParticipantCount > 0 && (
                    <text className="chat-active-call-count" text-maxline="1">
                      {t('call.ongoingParticipants', {
                        count: conversationActiveCall.activeParticipantCount,
                      })}
                    </text>
                  )}
                </view>
              </view>

              {isJoinedThisCall ? (
                <view className="chat-active-call-incall-pill">
                  <text className="chat-active-call-incall-text" text-maxline="1">
                    {t('call.inCall')}
                  </text>
                </view>
              ) : (
                <view
                  className={
                    callCtx?.callBusy
                      ? 'chat-active-call-join-btn chat-active-call-join-btn--disabled'
                      : 'chat-active-call-join-btn'
                  }
                  accessibility-element={true}
                  accessibility-label={t('call.joinCall')}
                  accessibility-traits="button"
                  bindtap={() => {
                    if (!callCtx?.callBusy) {
                      void callCtx?.joinCall(conversationActiveCall);
                    }
                  }}
                >
                  <text className="chat-active-call-join-text" text-maxline="1">
                    {t('call.joinCall')}
                  </text>
                </view>
              )}
            </view>
          )}

          {!!callErrorMessage && (
            <view
              className="chat-call-error-pill"
              accessibility-element={true}
              accessibility-label={callErrorMessage}
              accessibility-traits="button"
              bindtap={() => callCtx?.clearCallError()}
            >
              <text className="chat-call-error-text" text-maxline="2">
                {callErrorMessage}
              </text>
            </view>
          )}

          {!chatConnected && (
            <view className="chat-header-offline-pill">
              <view className="chat-offline-dot" />
              <text className="chat-offline-text" text-maxline="1">
                {t('chat.offlineStatus')}
              </text>
            </view>
          )}

          {!chatInfoOpen && !!bubbleFeedback && (
            <view className="chat-header-feedback-pill">
              <text className="chat-header-feedback-text" text-maxline="2">
                {bubbleFeedback}
              </text>
            </view>
          )}
        </view>

        <scroll-view
          id="chat-messages-scroll"
          className={
            quickReactMessageId
              ? 'chat-messages-scroll chat-messages-scroll--reacting'
              : 'chat-messages-scroll'
          }
          scroll-orientation="vertical"
          bindscroll={handleMessagesScroll}
          bindscrollend={handleMessagesScroll}
        >
          <view className={messagesListClass}>
            {Boolean(quickReactMessageId) && (
              <view
                className="chat-reaction-scrim"
                accessibility-element={true}
                accessibility-label={t('header.close')}
                accessibility-traits="button"
                bindtap={() => setQuickReactMessageId(null)}
              />
            )}
            {!!messagesError && (
              <view className="status-banner status-banner--error chat-thread-error-banner">
                <text className="status-banner-text status-banner-text--error">
                  {messagesError}
                </text>
                <view
                  className="chat-secondary-btn chat-error-retry-btn"
                  accessibility-element={true}
                  accessibility-label={t('chat.refresh')}
                  bindtap={handleRefreshMessages}
                >
                  <text className="chat-secondary-btn-text">{t('chat.refresh')}</text>
                </view>
              </view>
            )}

            {messagesLoading && activeMessages.length === 0 ? (
              <view className="chat-empty-box">
                <text className="muted-text">{t('chat.loadingMessages')}</text>
              </view>
            ) : activeMessages.length === 0 && !messagesError ? (
              <view className="chat-empty-box">
                <text className="muted-text">{t('chat.emptyMessages')}</text>
              </view>
            ) : activeMessages.length === 0 ? null : (
              activeMessages.map((msg, index) => {
                const isOwn = Boolean(auth.userId && msg.sender.id === auth.userId);
                const prevMsg = index > 0 ? activeMessages[index - 1] : undefined;
                const nextMsg =
                  index < activeMessages.length - 1 ? activeMessages[index + 1] : undefined;
                const isFirstInGroup = !areMessagesInSameBurst(prevMsg, msg);
                const isLastInGroup = !areMessagesInSameBurst(msg, nextMsg);
                const senderName = resolveGroupMemberDisplayName(activeConversation, msg.sender);
                const liveSenderMember = activeConversation?.members.find(
                  (m) => m.id === msg.sender.id,
                );
                const senderInitials = getAuthorInitials(
                  liveSenderMember?.fullName || msg.sender.fullName,
                  liveSenderMember?.username || msg.sender.username,
                );
                const senderAvatar = resolveMediaUrl(
                  liveSenderMember?.avatarUrl || msg.sender.avatarUrl,
                );
                const senderAvatarKey = `msg-avatar-${msg.id}-${senderAvatar}`;
                const timeLabel = formatRelativeTime(msg.createdAt, t);
                const shared = msg.sharedPost;
                const sharedImg = shared ? resolveMediaUrl(shared.image) : '';
                const sharedImgKey = `msg-shared-${msg.id}`;
                const attachments = msg.attachments ?? [];
                const reactions = msg.reactions ?? [];
                const sticker = msg.sticker ?? null;
                const stickerImgKey = `msg-sticker-${msg.id}`;
                const isOptimisticSticker = isOptimisticStickerMessageId(msg.id);
                const isOptimisticAny = isOptimisticChatMessageId(msg.id);
                const isQuickReactOpen = !isOptimisticAny && quickReactMessageId === msg.id;
                const isHighlighted = highlightedMessageId === msg.id;
                const isSwipingThis = Boolean(
                  activeSwipe && activeSwipe.msgId === msg.id && activeSwipe.offsetX > 0,
                );
                const swipeOffsetPx = isSwipingThis ? (activeSwipe?.offsetX ?? 0) : 0;
                const swipeReady = Boolean(isSwipingThis && activeSwipe?.ready);
                const swipeProgress = Math.min(1, swipeOffsetPx / SWIPE_QUOTE_TRIGGER_PX);
                const swipeRowStyle = isSwipingThis
                  ? `transform:translateX(${swipeOffsetPx}px);transition:none;`
                  : undefined;
                const swipeBadgeStyle = isSwipingThis
                  ? `opacity:${Math.max(0.15, swipeProgress).toFixed(2)};transform:translateY(-50%) scale(${(0.68 + 0.36 * swipeProgress).toFixed(2)});`
                  : undefined;
                const replyTo = msg.replyTo ?? null;
                const replySenderName = replyTo
                  ? resolveGroupMemberDisplayName(activeConversation, replyTo.sender)
                  : '';
                const replySummary = replyTo
                  ? resolveReplyPreviewSummary(replyTo, t, locale, auth.token)
                  : null;
                const replyThumbKey = replyTo ? `msg-reply-thumb-${msg.id}-${replyTo.id}` : '';
                const reactedEmojiSet = new Set(
                  reactions.filter((r) => r.reactedByMe).map((r) => r.emoji),
                );
                const quickReactBarClass = [
                  'chat-quick-react-bar',
                  quickReactPlacement === 'bottom'
                    ? 'chat-quick-react-bar--bottom'
                    : 'chat-quick-react-bar--top',
                  isOwn ? 'chat-quick-react-bar--own' : 'chat-quick-react-bar--peer',
                ].join(' ');
                const messageLongPressProps = isOptimisticAny
                  ? {}
                  : {
                      bindlongpress: (evt: MessagePressEventLike) => {
                        handleNativeLongPress(msg.id, evt, index);
                      },
                      bindtouchstart: (evt: MessagePressEventLike) => {
                        startMessageLongPress(msg.id, 'touch', evt, index);
                        startMessageSwipe(msg.id, evt);
                      },
                      bindtouchmove: (evt: MessagePressEventLike) => {
                        moveAnyActiveLongPress(evt, msg.id);
                        moveActiveSwipe(evt, msg.id);
                      },
                      bindtouchend: () => {
                        clearLongPressTimer(false);
                        endActiveSwipe(false, msg.id);
                      },
                      bindtouchcancel: () => {
                        clearLongPressTimer(true);
                        endActiveSwipe(true, msg.id);
                      },
                      bindmousedown: (evt: MessagePressEventLike) => {
                        startMessageLongPress(msg.id, 'mouse', evt, index);
                      },
                      bindmousemove: (evt: MessagePressEventLike) => {
                        moveAnyActiveLongPress(evt, msg.id);
                      },
                      bindmouseup: () => clearLongPressTimer(false),
                    };

                const rowClassName = [
                  'chat-msg-row',
                  isOwn ? 'chat-msg-row--own' : 'chat-msg-row--peer',
                  isQuickReactOpen ? 'chat-msg-row--selected' : '',
                  isHighlighted ? 'chat-msg-row--highlighted' : '',
                  reactions.length > 0 ? 'chat-msg-row--has-reactions' : '',
                  index > 0
                    ? isFirstInGroup
                      ? 'chat-msg-row--group-start'
                      : 'chat-msg-row--grouped'
                    : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                const bubbleClassName = [
                  'chat-bubble',
                  isOwn ? 'chat-bubble--own' : 'chat-bubble--peer',
                  isLastInGroup ? 'chat-bubble--tail' : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                const renderQuotedHeader = (standalone: boolean) => {
                  if (!replyTo || !replySummary) {
                    return null;
                  }
                  const quoteCardClass = [
                    'chat-bubble-quote',
                    isOwn ? 'chat-bubble-quote--own' : 'chat-bubble-quote--peer',
                    standalone ? 'chat-bubble-quote--standalone' : '',
                  ]
                    .filter(Boolean)
                    .join(' ');
                  const quoteIconColor =
                    isOwn && !standalone ? 'rgba(255, 255, 255, 0.88)' : mutedIconColor;
                  return (
                    <view
                      className={quoteCardClass}
                      accessibility-element={true}
                      accessibility-label={`${t('chat.jumpToQuotedMessage')}: ${replySenderName} ${replySummary.snippet}`}
                      accessibility-traits="button"
                      bindtap={() => {
                        if (shouldSuppressMessageTap(msg.id)) {
                          return;
                        }
                        handleJumpToQuotedMessage(replyTo.id);
                      }}
                    >
                      <view
                        className={
                          isOwn && !standalone
                            ? 'chat-bubble-quote-bar chat-bubble-quote-bar--own'
                            : 'chat-bubble-quote-bar'
                        }
                      />
                      <view className="chat-bubble-quote-body">
                        <text
                          className={
                            isOwn && !standalone
                              ? 'chat-bubble-quote-sender chat-bubble-quote-sender--own'
                              : 'chat-bubble-quote-sender'
                          }
                          text-maxline="1"
                        >
                          {replySenderName}
                        </text>
                        <view className="chat-bubble-quote-snippet-row">
                          {replySummary.iconName && (
                            <NavIcon
                              name={replySummary.iconName}
                              size={12}
                              color={quoteIconColor}
                            />
                          )}
                          <text
                            className={
                              isOwn && !standalone
                                ? 'chat-bubble-quote-text chat-bubble-quote-text--own'
                                : 'chat-bubble-quote-text'
                            }
                            text-maxline="2"
                          >
                            {replySummary.snippet}
                          </text>
                        </view>
                      </view>
                      {replySummary.thumbUrl && !failedImages[replyThumbKey] && (
                        <image
                          className="chat-bubble-quote-thumb"
                          src={replySummary.thumbUrl}
                          mode="aspectFill"
                          binderror={() => handleImageError(replyThumbKey)}
                        />
                      )}
                    </view>
                  );
                };

                return (
                  <view key={msg.id} id={`chat-msg-${msg.id}`} className={rowClassName}>
                    {isGroup && !isOwn && isFirstInGroup && (
                      <text className="chat-msg-sender" text-maxline="1">
                        {senderName}
                      </text>
                    )}

                    <view className="chat-msg-swipe-track">
                      {isSwipingThis && swipeOffsetPx >= 4 && (
                        <view
                          className={
                            swipeReady
                              ? 'chat-swipe-quote-badge chat-swipe-quote-badge--ready'
                              : 'chat-swipe-quote-badge'
                          }
                          style={swipeBadgeStyle}
                        >
                          <NavIcon
                            name="quote"
                            size={18}
                            color={swipeReady ? '#ffffff' : primaryIconColor}
                          />
                        </view>
                      )}

                      <view
                        className={
                          isOwn
                            ? 'chat-msg-bubble-row chat-msg-bubble-row--own'
                            : 'chat-msg-bubble-row chat-msg-bubble-row--peer'
                        }
                        style={swipeRowStyle}
                      >
                      {!isOwn &&
                        (isLastInGroup ? (
                          senderAvatar && !failedImages[senderAvatarKey] ? (
                            <image
                              className="chat-avatar chat-avatar--xs chat-msg-avatar"
                              src={senderAvatar}
                              mode="aspectFill"
                              binderror={() => handleImageError(senderAvatarKey)}
                            />
                          ) : (
                            <view className="chat-avatar chat-avatar--xs chat-avatar--fallback chat-msg-avatar">
                              <text className="chat-avatar-text chat-avatar-text--xs">
                                {senderInitials}
                              </text>
                            </view>
                          )
                        ) : (
                          <view className="chat-msg-avatar-spacer" />
                        ))}

                      <view
                        className={
                          isOwn
                            ? 'chat-msg-col chat-msg-col--own'
                            : 'chat-msg-col chat-msg-col--peer'
                        }
                      >
                        <view
                          className={
                            isOwn
                              ? 'chat-msg-body-wrap chat-msg-body-wrap--own chat-msg-pressable'
                              : 'chat-msg-body-wrap chat-msg-body-wrap--peer chat-msg-pressable'
                          }
                        >
                          {isQuickReactOpen && (
                            <view className={quickReactBarClass}>
                              {QUICK_REACTION_EMOJIS.map((quickEmoji) => {
                                const active = reactedEmojiSet.has(quickEmoji);
                                return (
                                  <view
                                    key={`${msg.id}-qr-${quickEmoji}`}
                                    className={
                                      active
                                        ? 'chat-quick-react-btn chat-quick-react-btn--active'
                                        : 'chat-quick-react-btn'
                                    }
                                    accessibility-element={true}
                                    accessibility-label={`${t('chat.reactToMessage')} ${quickEmoji}`}
                                    accessibility-traits="button"
                                    bindtap={() => {
                                      void handleToggleReaction(msg.id, quickEmoji);
                                    }}
                                  >
                                    <text className="chat-quick-react-emoji">{quickEmoji}</text>
                                  </view>
                                );
                              })}
                              <view
                                className="chat-quick-react-more-btn"
                                accessibility-element={true}
                                accessibility-label={t('chat.moreReactions')}
                                accessibility-traits="button"
                                bindtap={() => handleOpenReactionEmojiPicker(msg.id)}
                              >
                                <NavIcon name="plus" size={16} color={primaryIconColor} />
                              </view>
                              <view className="chat-quick-react-divider" />
                              <view
                                className="chat-quick-react-quote-btn"
                                accessibility-element={true}
                                accessibility-label={t('chat.quoteAction')}
                                accessibility-traits="button"
                                bindtap={() => handleStartQuoteMessage(msg)}
                              >
                                <NavIcon name="quote" size={15} color={primaryIconColor} />
                                <text className="chat-quick-react-quote-text" text-maxline="1">
                                  {t('chat.quoteAction')}
                                </text>
                              </view>
                            </view>
                          )}

                          {!msg.content && renderQuotedHeader(true)}

                          {!!msg.content && (
                            <view
                              className={bubbleClassName}
                              {...messageLongPressProps}
                            >
                              {renderQuotedHeader(false)}
                              <text
                                className={
                                  isOwn
                                    ? 'chat-bubble-text chat-bubble-text--own'
                                    : 'chat-bubble-text'
                                }
                              >
                                {msg.content}
                              </text>
                            </view>
                          )}

                          {sticker &&
                            (!failedImages[stickerImgKey] ? (
                              <view
                                className={
                                  isOptimisticSticker
                                    ? 'chat-sticker-wrap chat-sticker-wrap--sending'
                                    : 'chat-sticker-wrap'
                                }
                                accessibility-element={true}
                                accessibility-label={getStickerLocalizedLabel(sticker, locale)}
                                {...messageLongPressProps}
                              >
                                <image
                                  className="chat-sticker-image"
                                  src={resolveMediaUrl(sticker.url)}
                                  mode="aspectFit"
                                  binderror={() => handleImageError(stickerImgKey)}
                                />
                              </view>
                            ) : (
                              <view
                                className={bubbleClassName}
                                {...messageLongPressProps}
                              >
                                <text
                                  className={
                                    isOwn
                                      ? 'chat-bubble-text chat-bubble-text--own'
                                      : 'chat-bubble-text'
                                  }
                                >
                                  {t('chat.stickerPreview', {
                                    label: getStickerLocalizedLabel(sticker, locale),
                                  })}
                                </text>
                              </view>
                            ))}

                          {attachments.length > 0 && (
                            <view
                              className={
                                msg.content
                                  ? 'chat-attachments-stack chat-attachments-stack--spaced'
                                  : 'chat-attachments-stack'
                              }
                            >
                              {attachments.map((att) => {
                                const attImgKey = `msg-att-${msg.id}-${att.id}`;
                                const isVideo = isChatVideoAttachment(att);
                                const isImage = !isVideo && isChatImageAttachment(att);
                                if (isImage) {
                                  const inlineUrl = resolveChatAttachmentUrl(
                                    att.downloadUrl,
                                    auth.token,
                                    { inline: true },
                                  );
                                  if (inlineUrl && !failedImages[attImgKey]) {
                                    return (
                                      <view
                                        key={att.id}
                                        className="chat-attachment-image-wrap"
                                        accessibility-element={true}
                                        accessibility-label={`${t('chat.viewPhoto')} ${att.fileName}`}
                                        accessibility-traits="button"
                                        bindtap={() => {
                                          if (shouldSuppressMessageTap(msg.id)) {
                                            return;
                                          }
                                          void handleOpenMediaViewer(
                                            threadMediaAttachments,
                                            att.id,
                                          );
                                        }}
                                        {...messageLongPressProps}
                                      >
                                        <image
                                          className="chat-attachment-image"
                                          src={inlineUrl}
                                          mode="aspectFill"
                                          binderror={() => handleImageError(attImgKey)}
                                        />
                                      </view>
                                    );
                                  }
                                  return (
                                    <view
                                      key={att.id}
                                      className="chat-attachment-image-wrap chat-attachment-image-wrap--fallback"
                                      accessibility-element={true}
                                      accessibility-label={`${t('chat.viewPhoto')} ${att.fileName}`}
                                      accessibility-traits="button"
                                      bindtap={() => {
                                        if (shouldSuppressMessageTap(msg.id)) {
                                          return;
                                        }
                                        void handleOpenMediaViewer(
                                          threadMediaAttachments,
                                          att.id,
                                        );
                                      }}
                                      {...messageLongPressProps}
                                    >
                                      <NavIcon name="image" size={28} color={mutedIconColor} />
                                    </view>
                                  );
                                }
                                if (isVideo) {
                                  return (
                                    <view
                                      key={att.id}
                                      className="chat-att-video-card"
                                      accessibility-element={true}
                                      accessibility-label={`${t('chat.playVideo')} ${att.fileName}`}
                                      accessibility-traits="button"
                                      bindtap={() => {
                                        if (shouldSuppressMessageTap(msg.id)) {
                                          return;
                                        }
                                        void handleOpenMediaViewer(threadMediaAttachments, att.id);
                                      }}
                                      {...messageLongPressProps}
                                    >
                                      <view className="chat-att-video-badge">
                                        <text className="chat-att-video-badge-text" text-maxline="1">
                                          {`VIDEO · ${formatFileSize(att.sizeBytes)}`}
                                        </text>
                                      </view>
                                      <view className="chat-att-video-play-orb">
                                        <NavIcon name="play" size={24} color="#ffffff" />
                                      </view>
                                    </view>
                                  );
                                }
                                return (
                                  <view
                                    key={att.id}
                                    className="chat-file-card chat-att-file-card"
                                    accessibility-element={true}
                                    accessibility-label={`${t('chat.downloadFile')} ${att.fileName}`}
                                    accessibility-traits="button"
                                    bindtap={() => {
                                      if (shouldSuppressMessageTap(msg.id)) {
                                        return;
                                      }
                                      void handleDownloadAttachment(att);
                                    }}
                                    {...messageLongPressProps}
                                  >
                                    <view className="chat-file-icon-box">
                                      <NavIcon
                                        name="file"
                                        size={20}
                                        color="var(--accent-ink)"
                                      />
                                    </view>
                                    <view className="chat-file-meta">
                                      <text className="chat-file-name" text-maxline="1">
                                        {att.fileName}
                                      </text>
                                      <text className="chat-file-info" text-maxline="1">
                                        {`${getFileExtensionLabel(att.fileName, att.mimeType)} · ${formatFileSize(att.sizeBytes)}`}
                                      </text>
                                    </view>
                                    <view className="chat-file-download-btn">
                                      <NavIcon name="download" size={18} color={primaryIconColor} />
                                    </view>
                                  </view>
                                );
                              })}
                            </view>
                          )}

                          {shared && (
                            <view
                              className={
                                msg.content || attachments.length > 0
                                  ? 'chat-shared-post-card chat-shared-post-card--spaced'
                                  : 'chat-shared-post-card'
                              }
                              accessibility-element={true}
                              accessibility-label={shared.title}
                              bindtap={() => {
                                if (shouldSuppressMessageTap(msg.id)) {
                                  return;
                                }
                                handleOpenSharedPost(shared);
                              }}
                              {...messageLongPressProps}
                            >
                              <view className="chat-shared-post-badge">
                                <text className="chat-shared-post-badge-text">
                                  {t('chat.sharedPost')}
                                </text>
                              </view>

                              {sharedImg && !failedImages[sharedImgKey] && (
                                <image
                                  className="chat-shared-post-image"
                                  src={sharedImg}
                                  mode="aspectFill"
                                  binderror={() => handleImageError(sharedImgKey)}
                                />
                              )}

                              <text className="chat-shared-post-title" text-maxline="2">
                                {shared.title}
                              </text>

                              {!!shared.description && (
                                <text className="chat-shared-post-desc" text-maxline="2">
                                  {shared.description}
                                </text>
                              )}

                              {(!!shared.authorFullName || !!shared.authorUsername) && (
                                <text className="chat-shared-post-author" text-maxline="1">
                                  {shared.authorFullName || `@${shared.authorUsername}`}
                                </text>
                              )}

                              {shared.categories.length > 0 && (
                                <view className="chat-shared-post-tags">
                                  {shared.categories.slice(0, 2).map((cat, idx) => (
                                    <CategoryTag key={`${shared.id}-${cat}-${idx}`} name={cat} />
                                  ))}
                                </view>
                              )}

                              <view className="chat-shared-post-cta">
                                <text className="chat-shared-post-cta-text">{t('chat.openPost')}</text>
                              </view>
                            </view>
                          )}

                          {reactions.length > 0 && (
                            <view
                              className={
                                isOwn
                                  ? 'chat-reactions-row chat-reactions-row--own'
                                  : 'chat-reactions-row chat-reactions-row--peer'
                              }
                            >
                              {reactions.map((reaction) => {
                                const reactorNames = reaction.userIds
                                  .map((uid) => memberNameMap.get(uid))
                                  .filter((name): name is string => Boolean(name))
                                  .join(', ');
                                const reactionA11yLabel = reactorNames
                                  ? `${reaction.emoji} ${reaction.count} (${reactorNames})`
                                  : `${reaction.emoji} ${reaction.count}`;
                                return (
                                  <view
                                    key={`${msg.id}-react-${reaction.emoji}`}
                                    className={
                                      reaction.reactedByMe
                                        ? 'chat-reaction-pill chat-reaction-pill--active'
                                        : 'chat-reaction-pill'
                                    }
                                    accessibility-element={true}
                                    accessibility-label={reactionA11yLabel}
                                    accessibility-traits={
                                      reaction.reactedByMe ? 'selected' : 'button'
                                    }
                                    bindtap={() => {
                                      void handleToggleReaction(msg.id, reaction.emoji);
                                    }}
                                  >
                                    <text className="chat-reaction-emoji">{reaction.emoji}</text>
                                    <text
                                      className={
                                        reaction.reactedByMe
                                          ? 'chat-reaction-count chat-reaction-count--active'
                                          : 'chat-reaction-count'
                                      }
                                    >
                                      {String(reaction.count)}
                                    </text>
                                  </view>
                                );
                              })}
                            </view>
                          )}
                        </view>
                      </view>
                    </view>
                    </view>

                    {isLastInGroup && !!timeLabel && (
                      <text
                        className={
                          isOwn
                            ? 'chat-msg-time chat-msg-time--own'
                            : 'chat-msg-time chat-msg-time--peer'
                        }
                      >
                        {timeLabel}
                      </text>
                    )}
                  </view>
                );
              })
            )}
          </view>
        </scroll-view>

        <view
          className={
            emojiPickerOpen ? 'chat-composer chat-composer--tray-open' : 'chat-composer'
          }
        >
          <view className="chat-scroll-fade-bottom" />
          {uploadingAttachment && (
            <view className="chat-upload-strip">
              <NavIcon name="file" size={16} color="var(--accent-ink)" />
              <text className="chat-upload-strip-text" text-maxline="1">
                {t('chat.uploadingAttachment')}
              </text>
            </view>
          )}
          {!!attachmentError && (
            <view
              className="status-banner status-banner--error chat-composer-error"
              bindtap={() => setAttachmentError(null)}
            >
              <text className="status-banner-text status-banner-text--error">
                {attachmentError}
              </text>
            </view>
          )}
          {!!sendError && (
            <view
              className="status-banner status-banner--error chat-composer-error"
              bindtap={() => setSendError(null)}
            >
              <text className="status-banner-text status-banner-text--error">{sendError}</text>
            </view>
          )}

          <view className="chat-composer-row">
            <view
              className={
                composerActionsCollapsed
                  ? 'chat-composer-left-actions chat-composer-left-actions--collapsed'
                  : 'chat-composer-left-actions'
              }
            >
              {composerActionsCollapsed ? (
                <view
                  className="chat-header-orb chat-composer-icon-btn chat-composer-expand-btn"
                  accessibility-element={true}
                  accessibility-label={t('chat.expandComposerActions')}
                  accessibility-traits="button"
                  bindtap={handleExpandComposerActions}
                >
                  <NavIcon name="chevron-right" size={19} color={primaryIconColor} />
                </view>
              ) : (
                <>
                  <view
                    className={
                      uploadingAttachment
                        ? 'chat-header-orb chat-composer-icon-btn chat-composer-media-btn chat-header-orb--disabled'
                        : 'chat-header-orb chat-composer-icon-btn chat-composer-media-btn'
                    }
                    accessibility-element={true}
                    accessibility-label={t('chat.attachMedia')}
                    accessibility-traits="button"
                    bindtap={() => {
                      void handlePickAndUploadAttachment('media');
                    }}
                  >
                    <NavIcon name="photo-video" size={19} color={primaryIconColor} />
                  </view>

                  <view
                    className={
                      uploadingAttachment
                        ? 'chat-header-orb chat-composer-icon-btn chat-composer-attach-btn chat-header-orb--disabled'
                        : 'chat-header-orb chat-composer-icon-btn chat-composer-attach-btn'
                    }
                    accessibility-element={true}
                    accessibility-label={t('chat.attachFile')}
                    accessibility-traits="button"
                    bindtap={() => {
                      void handlePickAndUploadAttachment('file');
                    }}
                  >
                    <NavIcon name="paperclip" size={19} color={primaryIconColor} />
                  </view>
                </>
              )}
            </view>

            <view
              className={[
                'chat-composer-card',
                replyingTo ? 'chat-composer-card--quoting' : '',
                composerFocused ? 'chat-composer-card--focused' : '',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              {replyingTo && (() => {
                const composerQuoteSender = resolveGroupMemberDisplayName(
                  activeConversation,
                  replyingTo.sender,
                );
                const composerQuoteSummary = resolveReplyPreviewSummary(
                  replyingTo,
                  t,
                  locale,
                  auth.token,
                );
                const composerQuoteThumbKey = `composer-quote-thumb-${replyingTo.id}`;
                return (
                  <view className="chat-composer-quote">
                    <view className="chat-composer-quote-bar" />
                    <view className="chat-composer-quote-body">
                      <text className="chat-composer-quote-sender" text-maxline="1">
                        {composerQuoteSender}
                      </text>
                      <view className="chat-composer-quote-snippet-row">
                        {composerQuoteSummary.iconName && (
                          <NavIcon
                            name={composerQuoteSummary.iconName}
                            size={13}
                            color={mutedIconColor}
                          />
                        )}
                        <text className="chat-composer-quote-snippet" text-maxline="1">
                          {composerQuoteSummary.snippet}
                        </text>
                      </view>
                    </view>
                    {composerQuoteSummary.thumbUrl && !failedImages[composerQuoteThumbKey] && (
                      <image
                        className="chat-composer-quote-thumb"
                        src={composerQuoteSummary.thumbUrl}
                        mode="aspectFill"
                        binderror={() => handleImageError(composerQuoteThumbKey)}
                      />
                    )}
                    <view
                      className="chat-composer-quote-close"
                      accessibility-element={true}
                      accessibility-label={t('chat.cancelQuote')}
                      accessibility-traits="button"
                      bindtap={handleCancelQuote}
                    >
                      <NavIcon name="close" size={16} color="var(--accent-ink)" />
                    </view>
                  </view>
                );
              })()}

              <view className="chat-composer-input-row">
                <view
                  className="chat-composer-input-wrap"
                  bindtap={handleComposerInputWrapTap}
                >
                  <LynxInput
                    id="chat-message-input"
                    value={messageDraft}
                    onChange={handleComposerInputChange}
                    selection={composerSelection}
                    selectionVersion={composerSelectionVersion}
                    onSelectionChange={handleComposerSelectionChange}
                    keepFocusedVisual={emojiPickerOpen && !reactionPickerMessageId}
                    placeholder={t('chat.messagePlaceholder')}
                    maxLength={4000}
                    confirmType="send"
                    onFocus={handleComposerFocus}
                    onBlur={handleComposerBlur}
                    onConfirm={(next) => {
                      void handleSendMessage(next);
                    }}
                  />
                </view>

                <view
                  className={
                    emojiPickerOpen && !reactionPickerMessageId
                      ? 'chat-composer-inline-emoji-btn chat-composer-emoji-btn chat-composer-inline-emoji-btn--active'
                      : 'chat-composer-inline-emoji-btn chat-composer-emoji-btn'
                  }
                  accessibility-element={true}
                  accessibility-label={t('chat.emojiPicker')}
                  accessibility-traits="button"
                  bindtap={handleToggleComposerEmojiPicker}
                >
                  <NavIcon
                    name="smile"
                    size={20}
                    color={
                      emojiPickerOpen && !reactionPickerMessageId
                        ? selectedPillIconColor
                        : mutedIconColor
                    }
                  />
                </view>
              </view>
            </view>

            <view
              className={
                isSendActive
                  ? 'chat-send-btn chat-composer-send chat-send-btn--active'
                  : sendingMessage
                    ? 'chat-send-btn chat-composer-send chat-send-btn--sending'
                    : 'chat-send-btn chat-composer-send chat-send-btn--idle'
              }
              accessibility-element={true}
              accessibility-label={t('chat.send')}
              accessibility-traits="button"
              bindtap={() => {
                void handleSendMessage();
              }}
            >
              {sendingMessage ? (
                <text className="chat-send-dots">···</text>
              ) : (
                <NavIcon
                  name="send"
                  size={20}
                  color={isSendActive ? '#ffffff' : 'var(--ink-muted)'}
                />
              )}
              <text className="chat-sr-only">
                {sendingMessage ? t('chat.sending') : t('chat.send')}
              </text>
            </view>
          </view>
        </view>

        <view
          id="chat-inline-emoji-tray"
          className={
            emojiPickerOpen
              ? 'chat-inline-tray chat-inline-tray--open'
              : 'chat-inline-tray chat-inline-tray--closed'
          }
          style={inlineTrayStyle}
          catchtap={() => {}}
        >
          {emojiPickerOpen && (
            <>
              <view className="chat-inline-tray-header">
                {isReactionMode ? (
                  <text className="chat-sheet-title" text-maxline="1">
                    {t('chat.emojiPickerTitle')}
                  </text>
                ) : (
                  <view className="chat-picker-tabs">
                    <view
                      className={
                        effectiveTab === 'emoji'
                          ? 'chat-picker-tab chat-picker-tab--active'
                          : 'chat-picker-tab'
                      }
                      accessibility-element={true}
                      accessibility-label={t('chat.emojiTab')}
                      accessibility-traits={effectiveTab === 'emoji' ? 'selected' : 'button'}
                      bindtap={() => handleSelectPickerTab('emoji')}
                    >
                      <NavIcon
                        name="smile"
                        size={15}
                        color={
                          effectiveTab === 'emoji' ? selectedPillIconColor : primaryIconColor
                        }
                      />
                      <text
                        className={
                          effectiveTab === 'emoji'
                            ? 'chat-picker-tab-text chat-picker-tab-text--active'
                            : 'chat-picker-tab-text'
                        }
                      >
                        {t('chat.emojiTab')}
                      </text>
                    </view>

                    <view
                      className={
                        effectiveTab === 'sticker'
                          ? 'chat-picker-tab chat-picker-tab--active chat-sticker-tab-btn'
                          : 'chat-picker-tab chat-sticker-tab-btn'
                      }
                      accessibility-element={true}
                      accessibility-label={t('chat.stickerTab')}
                      accessibility-traits={effectiveTab === 'sticker' ? 'selected' : 'button'}
                      bindtap={() => handleSelectPickerTab('sticker')}
                    >
                      <NavIcon
                        name="sticker"
                        size={15}
                        color={
                          effectiveTab === 'sticker' ? selectedPillIconColor : primaryIconColor
                        }
                      />
                      <text
                        className={
                          effectiveTab === 'sticker'
                            ? 'chat-picker-tab-text chat-picker-tab-text--active'
                            : 'chat-picker-tab-text'
                        }
                      >
                        {t('chat.stickerTab')}
                      </text>
                    </view>
                  </view>
                )}

                <view
                  className="chat-sheet-close-btn chat-inline-tray-close-btn"
                  accessibility-element={true}
                  accessibility-label={t('header.close')}
                  accessibility-traits="button"
                  bindtap={closeEmojiPicker}
                >
                  <NavIcon name="close" size={17} color={primaryIconColor} />
                </view>
              </view>

              {effectiveTab === 'emoji' ? (
                <>
                  <scroll-view
                    key="emoji-cats-scroll"
                    className="chat-emoji-cats-scroll"
                    scroll-orientation="horizontal"
                  >
                    <view className="chat-emoji-cats-row">
                      <view
                        className={
                          emojiCategory === 'recent'
                            ? 'chat-filter-pill chat-filter-pill--active'
                            : 'chat-filter-pill'
                        }
                        accessibility-element={true}
                        accessibility-label={t('chat.emojiCategoryRecent')}
                        accessibility-traits={emojiCategory === 'recent' ? 'selected' : 'button'}
                        bindtap={() => setEmojiCategory('recent')}
                      >
                        <text
                          className={
                            emojiCategory === 'recent'
                              ? 'chat-filter-text chat-filter-text--active'
                              : 'chat-filter-text'
                          }
                        >
                          {t('chat.emojiCategoryRecent')}
                        </text>
                      </view>

                      {EMOJI_CATEGORIES.map((category) => {
                        const active = emojiCategory === category.id;
                        return (
                          <view
                            key={category.id}
                            className={
                              active
                                ? 'chat-filter-pill chat-filter-pill--active'
                                : 'chat-filter-pill'
                            }
                            accessibility-element={true}
                            accessibility-label={t(category.labelKey)}
                            accessibility-traits={active ? 'selected' : 'button'}
                            bindtap={() => setEmojiCategory(category.id)}
                          >
                            <text
                              className={
                                active
                                  ? 'chat-filter-text chat-filter-text--active'
                                  : 'chat-filter-text'
                              }
                            >
                              {`${category.icon} ${t(category.labelKey)}`}
                            </text>
                          </view>
                        );
                      })}
                    </view>
                  </scroll-view>

                  <scroll-view
                    key="emoji-grid-scroll"
                    className="chat-sheet-scroll chat-inline-tray-scroll"
                    scroll-orientation="vertical"
                  >
                    {(() => {
                      const activeEmojis =
                        emojiCategory === 'recent'
                          ? recentEmojis
                          : (EMOJI_CATEGORIES.find((c) => c.id === emojiCategory)?.emojis ?? []);
                      if (activeEmojis.length === 0) {
                        return (
                          <view className="chat-emoji-empty">
                            <text className="muted-text">{t('chat.emojiRecentEmpty')}</text>
                          </view>
                        );
                      }
                      return (
                        <view className="chat-emoji-grid">
                          {activeEmojis.map((emoji) => (
                            <view
                              key={`emoji-${emojiCategory}-${emoji}`}
                              className="chat-emoji-cell"
                              accessibility-element={true}
                              accessibility-label={emoji}
                              accessibility-traits="button"
                              bindtap={() => handleSelectEmoji(emoji)}
                            >
                              <text className="chat-emoji-char">{emoji}</text>
                            </view>
                          ))}
                        </view>
                      );
                    })()}
                  </scroll-view>
                </>
              ) : (
                <>
                  {stickerPacks.length > 1 && (
                    <scroll-view
                      key="sticker-packs-scroll"
                      className="chat-emoji-cats-scroll"
                      scroll-orientation="horizontal"
                    >
                      <view className="chat-emoji-cats-row">
                        {stickerPacks.map((pack) => {
                          const active = activePack?.id === pack.id;
                          return (
                            <view
                              key={pack.id}
                              className={
                                active
                                  ? 'chat-filter-pill chat-filter-pill--active'
                                  : 'chat-filter-pill'
                              }
                              accessibility-element={true}
                              accessibility-label={pack.name}
                              accessibility-traits={active ? 'selected' : 'button'}
                              bindtap={() => setActiveStickerPackId(pack.id)}
                            >
                              <text
                                className={
                                  active
                                    ? 'chat-filter-text chat-filter-text--active'
                                    : 'chat-filter-text'
                                }
                              >
                                {pack.name}
                              </text>
                            </view>
                          );
                        })}
                      </view>
                    </scroll-view>
                  )}

                  {(!!stickerFeedback || stickerCooldownRemainingMs > 0) && (
                    <view
                      className={
                        stickerFeedback
                          ? 'chat-sticker-cooldown-banner chat-sticker-cooldown-banner--warn'
                          : 'chat-sticker-cooldown-banner'
                      }
                    >
                      <text className="chat-sticker-cooldown-text" text-maxline="2">
                        {stickerFeedback ||
                          t('chat.stickerCooldownNotice', { seconds: cooldownSecondsText })}
                      </text>
                    </view>
                  )}

                  <scroll-view
                    key="sticker-grid-scroll"
                    className="chat-sheet-scroll chat-inline-tray-scroll"
                    scroll-orientation="vertical"
                  >
                    <view className="chat-sticker-sheet-body">
                      {recentStickers.length > 0 && (
                        <view className="chat-sticker-section">
                          <text className="chat-sticker-section-label">
                            {t('chat.stickerRecentSection')}
                          </text>
                          <view
                            className={
                              isStickerCoolingDown
                                ? 'chat-sticker-grid chat-sticker-grid--cooldown'
                                : 'chat-sticker-grid'
                            }
                          >
                            {recentStickers.slice(0, 4).map((sticker) => {
                              const label = getStickerLocalizedLabel(sticker, locale);
                              return (
                                <view
                                  key={`recent-stk-${sticker.packId}-${sticker.id}`}
                                  className="chat-sticker-cell"
                                  accessibility-element={true}
                                  accessibility-label={label}
                                  accessibility-traits="button"
                                  bindtap={() => {
                                    void handleSendSticker(sticker);
                                  }}
                                >
                                  <image
                                    className="chat-sticker-thumb"
                                    src={resolveMediaUrl(sticker.url)}
                                    mode="aspectFit"
                                  />
                                  <text className="chat-sticker-label" text-maxline="1">
                                    {label}
                                  </text>
                                </view>
                              );
                            })}
                          </view>
                        </view>
                      )}

                      {activePack && (
                        <view className="chat-sticker-section">
                          <text className="chat-sticker-section-label">{activePack.name}</text>
                          <view
                            className={
                              isStickerCoolingDown
                                ? 'chat-sticker-grid chat-sticker-grid--cooldown'
                                : 'chat-sticker-grid'
                            }
                          >
                            {activePack.stickers.map((sticker) => {
                              const label = getStickerLocalizedLabel(sticker, locale);
                              return (
                                <view
                                  key={`stk-${sticker.packId}-${sticker.id}`}
                                  className="chat-sticker-cell"
                                  accessibility-element={true}
                                  accessibility-label={label}
                                  accessibility-traits="button"
                                  bindtap={() => {
                                    void handleSendSticker(sticker);
                                  }}
                                >
                                  <image
                                    className="chat-sticker-thumb"
                                    src={resolveMediaUrl(sticker.url)}
                                    mode="aspectFit"
                                  />
                                  <text className="chat-sticker-label" text-maxline="1">
                                    {label}
                                  </text>
                                </view>
                              );
                            })}
                          </view>
                        </view>
                      )}
                    </view>
                  </scroll-view>
                </>
              )}
            </>
          )}
        </view>

        {moreMenuOpen && !isBubbleMode && (
          <view className="chat-more-menu-overlay">
            <view
              className="chat-more-menu-backdrop"
              bindtap={() => setMoreMenuOpen(false)}
            />
            <view className="chat-header-more-popover" catchtap={() => {}}>
              <view
                className="chat-header-more-item chat-thread-info-btn"
                accessibility-element={true}
                accessibility-label={
                  isGroup ? t('chat.moreMenuGroupInfo') : t('chat.moreMenuInfo')
                }
                accessibility-traits="button"
                bindtap={() => {
                  setMoreMenuOpen(false);
                  handleOpenChatInfo();
                }}
              >
                <NavIcon
                  name={isGroup ? 'users' : 'info'}
                  size={18}
                  color={primaryIconColor}
                />
                <text className="chat-header-more-item-text" text-maxline="1">
                  {isGroup ? t('chat.moreMenuGroupInfo') : t('chat.moreMenuInfo')}
                </text>
              </view>

              {showBubbleOrb && (
                <view
                  className="chat-header-more-item chat-thread-bubble-btn"
                  accessibility-element={true}
                  accessibility-label={
                    isCurrentConvBubbleActive
                      ? t('chatBubble.closeBubbleAction')
                      : t('chatBubble.openBubbleAction')
                  }
                  accessibility-traits="button"
                  bindtap={() => {
                    setMoreMenuOpen(false);
                    if (targetConvId) {
                      if (isCurrentConvBubbleActive) {
                        void handleCloseNativeBubble(targetConvId);
                      } else {
                        void handleOpenNativeBubble(targetConvId);
                      }
                    }
                  }}
                >
                  <NavIcon
                    name="bubble"
                    size={18}
                    color={isCurrentConvBubbleActive ? 'var(--danger-ink)' : 'var(--accent-ink)'}
                    filled={isCurrentConvBubbleActive}
                  />
                  <text className="chat-header-more-item-text" text-maxline="1">
                    {isCurrentConvBubbleActive
                      ? t('chatBubble.closeBubbleAction')
                      : t('chatBubble.openBubbleAction')}
                  </text>
                </view>
              )}
            </view>
          </view>
        )}

        {chatInfoOpen && (
          <view className="chat-sheet-overlay">
            <view className="chat-sheet-backdrop" bindtap={closeChatInfoSheet} />
            <view className="chat-sheet-card" catchtap={() => {}}>
              <view
                className="chat-sheet-grabber-area"
                bindtouchstart={chatInfoSwipe.onTouchStart}
                bindtouchmove={chatInfoSwipe.onTouchMove}
                bindtouchend={chatInfoSwipe.onTouchEnd}
              >
                <view className="chat-sheet-grabber" />
              </view>

              <view className="chat-sheet-header">
                <text className="chat-sheet-title" text-maxline="1">
                  {t('chat.infoTitle')}
                </text>
                <view
                  className="chat-sheet-close-btn"
                  accessibility-element
                  accessibility-label={t('header.close')}
                  bindtap={closeChatInfoSheet}
                >
                  <NavIcon name="close" size={18} color={primaryIconColor} />
                </view>
              </view>

              <scroll-view className="chat-sheet-scroll" scroll-orientation="vertical">
                <view className="chat-sheet-body">
                  {/* Conversation Summary */}
                  <view className="chat-info-summary">
                    <view className="chat-avatar-wrap">
                      {resolvedHeaderAvatar && !failedImages[headerAvatarKey] ? (
                        <image
                          className="chat-avatar chat-avatar--lg"
                          src={resolvedHeaderAvatar}
                          mode="aspectFill"
                          binderror={() => handleImageError(headerAvatarKey)}
                        />
                      ) : (
                        <view
                          className={
                            isGroup
                              ? 'chat-avatar chat-avatar--lg chat-avatar--group'
                              : 'chat-avatar chat-avatar--lg chat-avatar--fallback'
                          }
                        >
                          <text className="chat-avatar-text chat-avatar-text--lg">
                            {convDisplay.initials}
                          </text>
                        </view>
                      )}
                      {!isGroup && isPeerOnline && (
                        <view
                          className="chat-online-dot chat-online-dot--lg"
                          accessibility-label={t('chat.onlineA11y')}
                        />
                      )}
                    </view>

                    {isGroup && (
                      <view className="chat-group-avatar-actions">
                        <view
                          className={
                            groupAvatarUploading || groupAvatarRemoving
                              ? 'chat-group-avatar-btn chat-group-avatar-btn--disabled'
                              : 'chat-group-avatar-btn'
                          }
                          accessibility-element={true}
                          accessibility-label={t('chat.changeGroupAvatar')}
                          accessibility-traits="button"
                          bindtap={() => {
                            void handleUploadGroupAvatar();
                          }}
                        >
                          <NavIcon name="camera" size={15} color="var(--accent-ink)" />
                          <text className="chat-group-avatar-btn-text" text-maxline="1">
                            {groupAvatarUploading
                              ? t('chat.uploadingGroupAvatar')
                              : t('chat.changeGroupAvatar')}
                          </text>
                        </view>

                        {Boolean(resolvedHeaderAvatar) && (
                          <view
                            className={
                              groupAvatarUploading || groupAvatarRemoving
                                ? 'chat-group-avatar-btn chat-group-avatar-btn--danger chat-group-avatar-btn--disabled'
                                : 'chat-group-avatar-btn chat-group-avatar-btn--danger'
                            }
                            accessibility-element={true}
                            accessibility-label={t('chat.removeGroupAvatar')}
                            accessibility-traits="button"
                            bindtap={() => {
                              void handleRemoveGroupAvatar();
                            }}
                          >
                            <NavIcon name="trash" size={15} color="var(--danger-ink)" />
                            <text className="chat-group-avatar-btn-text chat-group-avatar-btn-text--danger" text-maxline="1">
                              {groupAvatarRemoving
                                ? t('chat.removingGroupAvatar')
                                : t('chat.removeGroupAvatar')}
                            </text>
                          </view>
                        )}
                      </view>
                    )}

                    {isGroup && !!groupAvatarError && (
                      <view className="status-banner status-banner--error chat-bubble-feedback-banner">
                        <text className="status-banner-text status-banner-text--error">
                          {groupAvatarError}
                        </text>
                      </view>
                    )}

                    <text className="chat-info-title" text-maxline="2">
                      {convDisplay.title}
                    </text>

                    {!!headerSubtitle && (
                      <text className="chat-info-subtitle" text-maxline="1">
                        {headerSubtitle}
                      </text>
                    )}

                    <view
                      className={
                        chatConnected
                          ? 'chat-status-pill chat-status-pill--live'
                          : 'chat-status-pill chat-status-pill--offline'
                      }
                    >
                      <view
                        className={
                          chatConnected
                            ? 'chat-status-dot chat-status-dot--live'
                            : 'chat-status-dot chat-status-dot--offline'
                        }
                      />
                      <text
                        className={
                          chatConnected
                            ? 'chat-status-text chat-status-text--live'
                            : 'chat-status-text chat-status-text--offline'
                        }
                      >
                        {chatConnected ? t('chat.live') : t('chat.offlineStatus')}
                      </text>
                    </view>

                    <view className="chat-info-quick-actions">
                      <view
                        className={
                          messagesLoading
                            ? 'chat-info-action-btn chat-info-action-btn--disabled'
                            : 'chat-info-action-btn'
                        }
                        accessibility-element
                        accessibility-label={t('chat.refresh')}
                        bindtap={handleRefreshMessages}
                      >
                        <NavIcon name="refresh" size={16} color={primaryIconColor} />
                        <text className="chat-info-action-text">{t('chat.refresh')}</text>
                      </view>

                      {!isGroup && !!peerUser?.username && (
                        <view
                          className="chat-info-action-btn chat-info-action-btn--accent"
                          accessibility-element
                          accessibility-label={`${t('chat.viewCv')} @${peerUser.username}`}
                          bindtap={() => handleOpenMemberCv(peerUser.username)}
                        >
                          <NavIcon name="external-link" size={16} color={primaryIconColor} />
                          <text className="chat-info-action-text" text-maxline="1">
                            {`${t('chat.viewCv')} (@${peerUser.username})`}
                          </text>
                        </view>
                      )}

                      {showBubbleOrb && (
                        <view
                          className="chat-info-action-btn chat-info-action-btn--accent"
                          accessibility-element={true}
                          accessibility-label={
                            isCurrentConvBubbleActive
                              ? t('chatBubble.closeBubbleAction')
                              : t('chatBubble.openBubbleAction')
                          }
                          accessibility-traits="button"
                          bindtap={() => {
                            if (targetConvId) {
                              if (isCurrentConvBubbleActive) {
                                void handleCloseNativeBubble(targetConvId);
                              } else {
                                void handleOpenNativeBubble(targetConvId);
                              }
                            }
                          }}
                        >
                          <NavIcon
                            name="bubble"
                            size={16}
                            color={
                              isCurrentConvBubbleActive ? 'var(--danger-ink)' : 'var(--accent-ink)'
                            }
                            filled={isCurrentConvBubbleActive}
                          />
                          <text className="chat-info-action-text" text-maxline="1">
                            {isCurrentConvBubbleActive
                              ? t('chatBubble.closeBubbleAction')
                              : t('chatBubble.openBubbleAction')}
                          </text>
                        </view>
                      )}
                    </view>

                    {!!bubbleFeedback && (
                      <view className="status-banner chat-bubble-feedback-banner">
                        <text className="status-banner-text">{bubbleFeedback}</text>
                      </view>
                    )}
                  </view>

                  {/* Group Members Roster + Embedded Add Members Picker */}
                  {isGroup && (
                    <view className="chat-info-section">
                      <view className="chat-info-section-header">
                        <text className="chat-panel-label" text-maxline="1">
                          {t('chat.groupMembersTitle', { count: effectiveGroupMemberCount })}
                        </text>

                        <view
                          className={
                            addMembersOpen
                              ? 'chat-add-trigger-btn chat-add-trigger-btn--active'
                              : 'chat-add-trigger-btn'
                          }
                          accessibility-element
                          accessibility-label={t('chat.addMembersAction')}
                          bindtap={() => {
                            setAddMembersOpen((prev) => !prev);
                            setAddMembersError(null);
                          }}
                        >
                          <NavIcon
                            name="user-plus"
                            size={15}
                            color={addMembersOpen ? selectedPillIconColor : primaryIconColor}
                          />
                          <text
                            className={
                              addMembersOpen
                                ? 'chat-add-trigger-text chat-add-trigger-text--active'
                                : 'chat-add-trigger-text'
                            }
                          >
                            {t('chat.addMembersAction')}
                          </text>
                        </view>
                      </view>

                      {!!memberFeedback && (
                        <view className="status-banner status-banner--success chat-feedback-banner">
                          <text className="status-banner-text status-banner-text--success">
                            {memberFeedback}
                          </text>
                          <view
                            className="chat-feedback-close"
                            accessibility-element
                            accessibility-label={t('header.close')}
                            bindtap={() => setMemberFeedback(null)}
                          >
                            <NavIcon name="close" size={14} color={mutedIconColor} />
                          </view>
                        </view>
                      )}

                      {addMembersOpen && (
                        <view className="chat-add-picker-card">
                          {remainingGroupSlots <= 0 ? (
                            <view className="status-banner">
                              <text className="status-banner-text">
                                {t('chat.groupFullBanner', { max: MAX_GROUP_MEMBERS })}
                              </text>
                            </view>
                          ) : (
                            <>
                              <LynxInput
                                id="chat-add-members-search"
                                value={addMemberSearch}
                                onChange={setAddMemberSearch}
                                placeholder={t('chat.searchUsersPlaceholder')}
                                confirmType="search"
                                clearable
                              />

                              {selectedAddUsers.length > 0 && (
                                <view className="chat-selected-chips-strip">
                                  {selectedAddUsers.map((user) => (
                                    <view
                                      key={`sel-add-${user.id}`}
                                      className="chat-member-chip chat-member-chip--selected"
                                      accessibility-element
                                      accessibility-label={user.fullName || user.username}
                                      bindtap={() => handleRemoveSelectedAddMember(user.id)}
                                    >
                                      <text className="chat-member-name" text-maxline="1">
                                        {user.fullName || `@${user.username}`}
                                      </text>
                                      <NavIcon name="close" size={13} color={primaryIconColor} />
                                    </view>
                                  ))}
                                </view>
                              )}

                              {directoryLoading && addableGroupUsers.length === 0 ? (
                                <text className="muted-text">{t('common.loading')}</text>
                              ) : addableGroupUsers.length === 0 ? (
                                <text className="muted-text">{t('common.empty')}</text>
                              ) : (
                                <view className="chat-candidate-list">
                                  {addableGroupUsers.map((user) => {
                                    const selected = selectedAddIdSet.has(user.id);
                                    const atLimit =
                                      !selected && selectedAddUsers.length >= remainingGroupSlots;
                                    const candAvatar = resolveMediaUrl(user.avatarUrl);
                                    const candImgKey = `add-cand-${user.id}`;
                                    const candInitials = getAuthorInitials(
                                      user.fullName,
                                      user.username,
                                    );
                                    return (
                                      <view
                                        key={user.id}
                                        className={
                                          selected
                                            ? 'chat-candidate-row chat-candidate-row--selected'
                                            : atLimit
                                              ? 'chat-candidate-row chat-candidate-row--disabled'
                                              : 'chat-candidate-row'
                                        }
                                        accessibility-element
                                        accessibility-label={user.fullName || user.username}
                                        bindtap={() => {
                                          if (!atLimit) {
                                            handleToggleAddMember(user);
                                          }
                                        }}
                                      >
                                        {candAvatar && !failedImages[candImgKey] ? (
                                          <image
                                            className="chat-avatar chat-avatar--xs"
                                            src={candAvatar}
                                            mode="aspectFill"
                                            binderror={() => handleImageError(candImgKey)}
                                          />
                                        ) : (
                                          <view className="chat-avatar chat-avatar--xs chat-avatar--fallback">
                                            <text className="chat-avatar-text chat-avatar-text--xs">
                                              {candInitials}
                                            </text>
                                          </view>
                                        )}

                                        <view className="chat-member-roster-meta">
                                          <text
                                            className="chat-member-roster-name"
                                            text-maxline="1"
                                          >
                                            {user.fullName || user.username}
                                          </text>
                                          <text
                                            className="chat-member-roster-handle"
                                            text-maxline="1"
                                          >
                                            {`@${user.username}`}
                                          </text>
                                        </view>

                                        <view
                                          className={
                                            selected
                                              ? 'chat-check-box chat-check-box--checked'
                                              : 'chat-check-box'
                                          }
                                        >
                                          {selected && (
                                            <NavIcon name="check" size={14} color="#ffffff" />
                                          )}
                                        </view>
                                      </view>
                                    );
                                  })}
                                </view>
                              )}

                              {!!addMembersError && (
                                <view className="status-banner status-banner--error">
                                  <text className="status-banner-text status-banner-text--error">
                                    {addMembersError}
                                  </text>
                                </view>
                              )}

                              <view className="chat-panel-actions">
                                <view
                                  className="chat-secondary-btn"
                                  accessibility-element
                                  accessibility-label={t('common.cancel')}
                                  bindtap={() => {
                                    setAddMembersOpen(false);
                                    setSelectedAddUsers([]);
                                    setAddMemberSearch('');
                                    setAddMembersError(null);
                                  }}
                                >
                                  <text className="chat-secondary-btn-text">
                                    {t('common.cancel')}
                                  </text>
                                </view>
                                <view
                                  className={
                                    selectedAddUsers.length === 0 || addingMembers
                                      ? 'btn-primary chat-compact-primary btn-primary--disabled'
                                      : 'btn-primary chat-compact-primary'
                                  }
                                  accessibility-element
                                  accessibility-label={t('chat.addSelectedCount', {
                                    count: selectedAddUsers.length,
                                  })}
                                  bindtap={() => {
                                    void handleSubmitAddMembers();
                                  }}
                                >
                                  <text className="btn-primary-text">
                                    {selectedAddUsers.length > 0
                                      ? t('chat.addSelectedCount', {
                                          count: selectedAddUsers.length,
                                        })
                                      : t('chat.addSelected')}
                                  </text>
                                </view>
                              </view>
                            </>
                          )}
                        </view>
                      )}

                      {membersList.length === 0 ? (
                        <text className="muted-text">{t('common.empty')}</text>
                      ) : (
                        <view className="chat-members-roster">
                          {membersList.map((member) => {
                            const memberAvatar = resolveMediaUrl(member.avatarUrl);
                            const memberImgKey = `member-${selectedConversationId}-${member.id}`;
                            const memberInitials = getAuthorInitials(
                              member.fullName,
                              member.username,
                            );
                            const isAdmin = member.role === 'admin' || member.role === 'owner';
                            const isSelf = Boolean(auth.userId && member.id === auth.userId);
                            const memberNick =
                              typeof member.nickname === 'string' ? member.nickname.trim() : '';
                            const memberRealName = member.fullName?.trim() || '';
                            const memberPrimaryName =
                              memberNick || memberRealName || member.username;
                            const memberSubLabel = memberNick
                              ? memberRealName
                                ? `${memberRealName} · @${member.username}`
                                : `@${member.username}`
                              : `@${member.username}`;
                            const isEditingNick = editingNicknameMemberId === member.id;
                            const memberPresence = resolveUserPresence(member, presenceByUserId);

                            return (
                              <view key={member.id} className="chat-member-roster-item">
                                <view className="chat-member-roster-row">
                                  <view className="chat-avatar-wrap">
                                    {memberAvatar && !failedImages[memberImgKey] ? (
                                      <image
                                        className="chat-avatar chat-avatar--sm"
                                        src={memberAvatar}
                                        mode="aspectFill"
                                        binderror={() => handleImageError(memberImgKey)}
                                      />
                                    ) : (
                                      <view className="chat-avatar chat-avatar--sm chat-avatar--fallback">
                                        <text className="chat-avatar-text">{memberInitials}</text>
                                      </view>
                                    )}
                                    {memberPresence.isOnline && (
                                      <view
                                        className="chat-online-dot chat-online-dot--sm"
                                        accessibility-label={t('chat.onlineA11y')}
                                      />
                                    )}
                                  </view>

                                  <view className="chat-member-roster-meta">
                                    <view className="chat-member-name-row">
                                      <text className="chat-member-roster-name" text-maxline="1">
                                        {memberPrimaryName}
                                      </text>
                                      {isAdmin && (
                                        <view className="chat-member-admin-badge">
                                          <text className="chat-member-admin-badge-text">
                                            {t('chat.adminBadge')}
                                          </text>
                                        </view>
                                      )}
                                    </view>
                                    <view className="chat-member-status-row">
                                      <text className="chat-member-roster-handle" text-maxline="1">
                                        {memberSubLabel}
                                      </text>
                                      {memberPresence.isOnline && (
                                        <text className="chat-member-online-label" text-maxline="1">
                                          {`· ${t('chat.onlineNow')}`}
                                        </text>
                                      )}
                                    </view>
                                  </view>

                                  <view className="chat-member-row-actions">
                                    <view
                                      className={
                                        isEditingNick
                                          ? 'chat-member-action-icon chat-member-action-icon--active'
                                          : 'chat-member-action-icon'
                                      }
                                      accessibility-element={true}
                                      accessibility-label={t('chat.editNickname')}
                                      accessibility-traits="button"
                                      bindtap={() => handleStartEditNickname(member)}
                                    >
                                      <NavIcon
                                        name="edit"
                                        size={16}
                                        color={isEditingNick ? 'var(--accent-ink)' : primaryIconColor}
                                      />
                                    </view>
                                    {!isSelf && (
                                      <view
                                        className="chat-member-action-icon"
                                        accessibility-element
                                        accessibility-label={`${t('chat.direct')} ${memberPrimaryName}`}
                                        catchtap={() => {
                                          void handleStartDirectChat(member);
                                        }}
                                      >
                                        <NavIcon name="chat" size={17} color={primaryIconColor} />
                                      </view>
                                    )}
                                    {!!member.username && (
                                      <view
                                        className="chat-member-action-icon"
                                        accessibility-element
                                        accessibility-label={`${t('chat.viewCv')} @${member.username}`}
                                        catchtap={() => handleOpenMemberCv(member.username)}
                                      >
                                        <NavIcon
                                          name="external-link"
                                          size={17}
                                          color={mutedIconColor}
                                        />
                                      </view>
                                    )}
                                  </view>
                                </view>

                                {isEditingNick && (
                                  <view className="chat-nickname-editor">
                                    <view className="chat-nickname-editor-top">
                                      <text className="chat-nickname-editor-label" text-maxline="1">
                                        {t('chat.nicknameLabel')}
                                      </text>
                                      <text className="chat-nickname-editor-count">
                                        {`${nicknameDraft.trim().length}/${MAX_MEMBER_NICKNAME_LENGTH}`}
                                      </text>
                                    </view>

                                    <LynxInput
                                      id={`chat-nickname-input-${member.id}`}
                                      value={nicknameDraft}
                                      onChange={(val) => {
                                        setNicknameDraft(val);
                                        if (nicknameError) {
                                          setNicknameError(null);
                                        }
                                      }}
                                      placeholder={t('chat.nicknamePlaceholder')}
                                      maxLength={MAX_MEMBER_NICKNAME_LENGTH}
                                      clearable
                                      onConfirm={() => {
                                        void handleSaveMemberNickname(member.id);
                                      }}
                                    />

                                    {!!nicknameError && (
                                      <view className="status-banner status-banner--error">
                                        <text className="status-banner-text status-banner-text--error">
                                          {nicknameError}
                                        </text>
                                      </view>
                                    )}

                                    <view className="chat-nickname-editor-actions">
                                      <view
                                        className="chat-secondary-btn chat-nickname-action-btn"
                                        accessibility-element={true}
                                        accessibility-label={t('common.cancel')}
                                        accessibility-traits="button"
                                        bindtap={() => {
                                          setEditingNicknameMemberId(null);
                                          setNicknameDraft('');
                                          setNicknameError(null);
                                        }}
                                      >
                                        <text className="chat-secondary-btn-text">
                                          {t('common.cancel')}
                                        </text>
                                      </view>

                                      {Boolean(memberNick) && (
                                        <view
                                          className={
                                            nicknameSaving
                                              ? 'chat-secondary-btn chat-nickname-action-btn chat-nickname-clear-btn chat-info-action-btn--disabled'
                                              : 'chat-secondary-btn chat-nickname-action-btn chat-nickname-clear-btn'
                                          }
                                          accessibility-element={true}
                                          accessibility-label={t('chat.clearNickname')}
                                          accessibility-traits="button"
                                          bindtap={() => {
                                            void handleSaveMemberNickname(member.id, true);
                                          }}
                                        >
                                          <text className="chat-secondary-btn-text chat-nickname-clear-text">
                                            {t('chat.clearNickname')}
                                          </text>
                                        </view>
                                      )}

                                      <view
                                        className={
                                          nicknameSaving
                                            ? 'btn-primary chat-compact-primary chat-nickname-action-btn btn-primary--disabled'
                                            : 'btn-primary chat-compact-primary chat-nickname-action-btn'
                                        }
                                        accessibility-element={true}
                                        accessibility-label={t('chat.saveNickname')}
                                        accessibility-traits="button"
                                        bindtap={() => {
                                          void handleSaveMemberNickname(member.id, false);
                                        }}
                                      >
                                        <text className="btn-primary-text">
                                          {nicknameSaving
                                            ? t('chat.savingNickname')
                                            : t('chat.saveNickname')}
                                        </text>
                                      </view>
                                    </view>
                                  </view>
                                )}
                              </view>
                            );
                          })}
                        </view>
                      )}
                    </view>
                  )}

                  {/* Shared Photos & Videos in Thread */}
                  <view className="chat-info-section">
                    <text className="chat-panel-label">
                      {`${t('chat.sharedMediaTitle')} (${sharedMediaInThread.length})`}
                    </text>

                    {sharedMediaInThread.length === 0 ? (
                      <view className="chat-shared-empty-card">
                        <text className="muted-text">{t('chat.sharedMediaEmpty')}</text>
                      </view>
                    ) : (
                      <view className="chat-shared-media-grid">
                        {sharedMediaInThread.map((att) => {
                          const isVideo = isChatVideoAttachment(att);
                          const sheetImgKey = `sheet-media-${att.id}`;
                          const inlineThumb = !isVideo
                            ? resolveChatAttachmentUrl(att.downloadUrl, auth.token, {
                                inline: true,
                              })
                            : '';
                          return (
                            <view
                              key={att.id}
                              className={
                                isVideo
                                  ? 'chat-shared-media-tile chat-shared-media-tile--video'
                                  : 'chat-shared-media-tile'
                              }
                              accessibility-element={true}
                              accessibility-label={`${isVideo ? t('chat.playVideo') : t('chat.viewPhoto')} ${att.fileName}`}
                              accessibility-traits="button"
                              bindtap={() => {
                                void handleOpenMediaViewer(sharedMediaInThread, att.id);
                              }}
                            >
                              {!isVideo && inlineThumb && !failedImages[sheetImgKey] ? (
                                <image
                                  className="chat-shared-media-img"
                                  src={inlineThumb}
                                  mode="aspectFill"
                                  binderror={() => handleImageError(sheetImgKey)}
                                />
                              ) : isVideo ? (
                                <>
                                  <view className="chat-shared-media-play-badge">
                                    <NavIcon name="play" size={18} color="#ffffff" />
                                  </view>
                                  <text className="chat-shared-media-video-tag" text-maxline="1">
                                    {`VIDEO · ${formatFileSize(att.sizeBytes)}`}
                                  </text>
                                </>
                              ) : (
                                <view className="chat-shared-media-fallback">
                                  <NavIcon name="image" size={20} color={primaryIconColor} />
                                </view>
                              )}
                            </view>
                          );
                        })}
                      </view>
                    )}
                  </view>

                  {/* Shared Non-Media Files in Thread */}
                  <view className="chat-info-section">
                    <text className="chat-panel-label">
                      {`${t('chat.sharedFilesTitle')} (${sharedFilesInThread.length})`}
                    </text>

                    {sharedFilesInThread.length === 0 ? (
                      <view className="chat-shared-empty-card">
                        <text className="muted-text">{t('chat.sharedFilesEmpty')}</text>
                      </view>
                    ) : (
                      <view className="chat-shared-sheet-list">
                        {sharedFilesInThread.map((att) => (
                          <view
                            key={att.id}
                            className="chat-shared-sheet-row"
                            accessibility-element={true}
                            accessibility-label={`${t('chat.downloadFile')} ${att.fileName}`}
                            accessibility-traits="button"
                            bindtap={() => {
                              void handleDownloadAttachment(att);
                            }}
                          >
                            <view className="chat-shared-sheet-thumb chat-shared-sheet-thumb--fallback">
                              <NavIcon name="file" size={18} color={primaryIconColor} />
                            </view>

                            <view className="chat-shared-sheet-meta">
                              <text className="chat-shared-sheet-title" text-maxline="1">
                                {att.fileName}
                              </text>
                              <text className="chat-shared-sheet-author" text-maxline="1">
                                {`${getFileExtensionLabel(att.fileName, att.mimeType)} · ${formatFileSize(att.sizeBytes)}`}
                              </text>
                            </view>

                            <NavIcon name="download" size={17} color={mutedIconColor} />
                          </view>
                        ))}
                      </view>
                    )}
                  </view>

                  {/* Shared Posts in Thread */}
                  <view className="chat-info-section">
                    <text className="chat-panel-label">
                      {`${t('chat.sharedPostsTitle')} (${sharedPostsInThread.length})`}
                    </text>

                    {sharedPostsInThread.length === 0 ? (
                      <view className="chat-shared-empty-card">
                        <text className="muted-text">{t('chat.sharedPostsEmpty')}</text>
                      </view>
                    ) : (
                      <view className="chat-shared-sheet-list">
                        {sharedPostsInThread.map((post) => {
                          const postThumb = resolveMediaUrl(post.image);
                          const thumbKey = `sheet-post-${post.id || post.slug}`;
                          return (
                            <view
                              key={post.id || post.slug}
                              className="chat-shared-sheet-row"
                              accessibility-element
                              accessibility-label={post.title}
                              bindtap={() => handleOpenSharedPost(post)}
                            >
                              {postThumb && !failedImages[thumbKey] ? (
                                <image
                                  className="chat-shared-sheet-thumb"
                                  src={postThumb}
                                  mode="aspectFill"
                                  binderror={() => handleImageError(thumbKey)}
                                />
                              ) : (
                                <view className="chat-shared-sheet-thumb chat-shared-sheet-thumb--fallback">
                                  <NavIcon name="share" size={18} color={primaryIconColor} />
                                </view>
                              )}

                              <view className="chat-shared-sheet-meta">
                                <text className="chat-shared-sheet-title" text-maxline="2">
                                  {post.title}
                                </text>
                                {(!!post.authorFullName || !!post.authorUsername) && (
                                  <text className="chat-shared-sheet-author" text-maxline="1">
                                    {post.authorFullName || `@${post.authorUsername}`}
                                  </text>
                                )}
                              </view>
                            </view>
                          );
                        })}
                      </view>
                    )}
                  </view>
                </view>
              </scroll-view>

              <view className="chat-sheet-footer">
                <view
                  className="chat-secondary-btn chat-sheet-done-btn"
                  accessibility-element
                  accessibility-label={t('header.close')}
                  bindtap={closeChatInfoSheet}
                >
                  <text className="chat-secondary-btn-text">{t('header.close')}</text>
                </view>
              </view>
            </view>
          </view>
        )}
      </view>
    );
  }

  // Conversation List View (no duplicate top bar repeating HeaderBar)
  return (
    <view className="chat-list-shell">
      <view className="chat-list-toolbar">
        <view className="chat-toolbar-search">
          <LynxInput
            id="chat-search-input"
            variant="glass-pill"
            leadingIcon="search"
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder={t('chat.searchPlaceholder')}
            confirmType="search"
            clearable
          />
        </view>

        {!isBubbleMode && chatBubble && chatBubble.nativeBubbleStatus.bubblesSupported && (
          <view
            className={
              chatBubble.activeBubbleIds.length > 0
                ? 'chat-toolbar-icon-btn chat-toolbar-bubble-btn chat-toolbar-bubble-btn--active'
                : 'chat-toolbar-icon-btn chat-toolbar-bubble-btn'
            }
            accessibility-element={true}
            accessibility-label={t('chatBubble.managerOpenAction', {
              active: chatBubble.activeBubbleIds.length,
              max: chatBubble.maxActiveBubbles,
            })}
            accessibility-traits="button"
            bindtap={() => {
              chatBubble.openBubbleManager();
            }}
          >
            <NavIcon
              name="bubble"
              size={17}
              color={chatBubble.activeBubbleIds.length > 0 ? 'var(--accent-ink)' : primaryIconColor}
              filled={chatBubble.activeBubbleIds.length > 0}
            />
            <text
              className={
                chatBubble.activeBubbleIds.length > 0
                  ? 'chat-toolbar-bubble-count chat-toolbar-bubble-count--active'
                  : 'chat-toolbar-bubble-count'
              }
            >
              {`${chatBubble.activeBubbleIds.length}/${chatBubble.maxActiveBubbles}`}
            </text>
          </view>
        )}

        <view
          className={
            chatLoading
              ? 'chat-toolbar-icon-btn chat-toolbar-icon-btn--loading'
              : 'chat-toolbar-icon-btn'
          }
          accessibility-element={true}
          accessibility-label={t('chat.refresh')}
          accessibility-traits="button"
          bindtap={handleRefreshConversations}
        >
          <NavIcon name="refresh" size={18} color={primaryIconColor} />
        </view>

        <view
          className="chat-toolbar-primary-btn"
          accessibility-element={true}
          accessibility-label={t('chat.newGroup')}
          accessibility-traits="button"
          bindtap={() => {
            setNewGroupOpen(true);
            setNewGroupError(null);
          }}
        >
          <NavIcon name="plus" size={20} color={primaryIconColor} />
        </view>
      </view>

      <scroll-view className="screen-scroll" scroll-orientation="vertical">
        <view className="screen-container chat-list-container">
          {!!listError && (
            <view className="status-banner status-banner--error">
              <text className="status-banner-text status-banner-text--error">{listError}</text>
            </view>
          )}
          {!listError && !!chatListError && chatConversations.length > 0 && (
            <view className="status-banner status-banner--error chat-thread-error-banner">
              <text className="status-banner-text status-banner-text--error">
                {chatListError}
              </text>
              <view
                className="chat-secondary-btn chat-error-retry-btn"
                accessibility-element={true}
                accessibility-label={t('common.retry')}
                accessibility-traits="button"
                bindtap={handleRefreshConversations}
              >
                <text className="chat-secondary-btn-text">{t('common.retry')}</text>
              </view>
            </view>
          )}

          <view className="chat-filter-row">
            <view
              className={
                filter === 'all' ? 'chat-filter-pill chat-filter-pill--active' : 'chat-filter-pill'
              }
              accessibility-element
              accessibility-label={t('chat.all')}
              bindtap={() => setFilter('all')}
            >
              <text
                className={
                  filter === 'all'
                    ? 'chat-filter-text chat-filter-text--active'
                    : 'chat-filter-text'
                }
              >
                {t('chat.all')}
              </text>
            </view>

            <view
              className={
                filter === 'groups'
                  ? 'chat-filter-pill chat-filter-pill--active'
                  : 'chat-filter-pill'
              }
              accessibility-element
              accessibility-label={t('chat.groups')}
              bindtap={() => setFilter('groups')}
            >
              <text
                className={
                  filter === 'groups'
                    ? 'chat-filter-text chat-filter-text--active'
                    : 'chat-filter-text'
                }
              >
                {groupCount > 0 ? `${t('chat.groups')} (${groupCount})` : t('chat.groups')}
              </text>
            </view>

            <view
              className={
                filter === 'unread'
                  ? 'chat-filter-pill chat-filter-pill--active'
                  : 'chat-filter-pill'
              }
              accessibility-element
              accessibility-label={t('chat.unread')}
              bindtap={() => setFilter('unread')}
            >
              <text
                className={
                  filter === 'unread'
                    ? 'chat-filter-text chat-filter-text--active'
                    : 'chat-filter-text'
                }
              >
                {unreadConvCount > 0
                  ? `${t('chat.unread')} (${unreadConvCount})`
                  : t('chat.unread')}
              </text>
            </view>

            {!chatConnected && (
              <view className="chat-offline-chip">
                <view className="chat-offline-dot" />
                <text className="chat-offline-text" text-maxline="1">
                  {t('chat.offlineStatus')}
                </text>
              </view>
            )}
          </view>

          {!!bubbleFeedback && (
            <view className="status-banner chat-bubble-feedback-banner">
              <text className="status-banner-text">{bubbleFeedback}</text>
            </view>
          )}

          {searchQuery.trim().length > 0 && (
            <view className="card-surface chat-people-box">
              <text className="chat-panel-label">{t('chat.peopleResults')}</text>
              {searchingUsers ? (
                <text className="muted-text">{t('common.loading')}</text>
              ) : searchUsers.length === 0 ? (
                <text className="muted-text">{t('common.empty')}</text>
              ) : (
                <view className="chat-people-list">
                  {searchUsers.map((user) => {
                    const initials = getAuthorInitials(user.fullName, user.username);
                    const userAvatar = resolveMediaUrl(user.avatarUrl);
                    const userImgKey = `search-user-${user.id}`;
                    const userPresence = resolveUserPresence(user, presenceByUserId);
                    return (
                      <view
                        key={user.id}
                        className="chat-person-row"
                        accessibility-element
                        accessibility-label={user.fullName || user.username}
                        bindtap={() => {
                          void handleStartDirectChat(user);
                        }}
                      >
                        <view className="chat-avatar-wrap">
                          {userAvatar && !failedImages[userImgKey] ? (
                            <image
                              className="chat-avatar chat-avatar--sm"
                              src={userAvatar}
                              mode="aspectFill"
                              binderror={() => handleImageError(userImgKey)}
                            />
                          ) : (
                            <view className="chat-avatar chat-avatar--sm chat-avatar--fallback">
                              <text className="chat-avatar-text">{initials}</text>
                            </view>
                          )}
                          {userPresence.isOnline && (
                            <view
                              className="chat-online-dot chat-online-dot--sm"
                              accessibility-label={t('chat.onlineA11y')}
                            />
                          )}
                        </view>
                        <view className="chat-person-meta">
                          <text className="chat-person-name" text-maxline="1">
                            {user.fullName || user.username}
                          </text>
                          <text className="chat-person-handle" text-maxline="1">
                            {`@${user.username}`}
                          </text>
                        </view>
                        <text className="chat-person-cta">{t('chat.direct')}</text>
                      </view>
                    );
                  })}
                </view>
              )}
            </view>
          )}

          {chatLoading && chatConversations.length === 0 ? (
            <view className="chat-empty-box">
              <text className="muted-text">{t('chat.loadingConversations')}</text>
            </view>
          ) : chatListError && chatConversations.length === 0 ? (
            <view className="empty-state chat-list-error-state">
              <view className="status-banner status-banner--error chat-thread-error-banner">
                <text className="status-banner-text status-banner-text--error">
                  {chatListError}
                </text>
              </view>
              <view
                className="btn-primary chat-empty-new-group-btn"
                accessibility-element={true}
                accessibility-label={t('common.retry')}
                accessibility-traits="button"
                bindtap={handleRefreshConversations}
              >
                <text className="btn-primary-text">{t('common.retry')}</text>
              </view>
            </view>
          ) : filteredConversations.length === 0 ? (
            <view className="empty-state">
              <text className="muted-text">{t('chat.emptyConversations')}</text>
              <view
                className="btn-primary chat-empty-new-group-btn"
                accessibility-element
                accessibility-label={t('chat.newGroup')}
                bindtap={() => {
                  setNewGroupOpen(true);
                  setNewGroupError(null);
                }}
              >
                <text className="btn-primary-text">{t('chat.newGroup')}</text>
              </view>
            </view>
          ) : (
            <view className="chat-conv-list">
              {filteredConversations.map((conv) => {
                const display = resolveConversationDisplay(conv, t);
                const isGroup = conv.kind === 'group';
                const timeLabel = formatRelativeTime(conv.lastMessageAt || conv.updatedAt, t);
                const unreadText = conv.unreadCount > 99 ? '99+' : String(conv.unreadCount);
                const convAvatar = resolveMediaUrl(display.avatarUrl);
                const convImgKey = `conv-${conv.id}-${convAvatar}`;
                const convPeerPresence =
                  !isGroup && conv.peerUser
                    ? resolveUserPresence(conv.peerUser, presenceByUserId)
                    : null;

                return (
                  <view
                    key={conv.id}
                    className={
                      conv.unreadCount > 0
                        ? 'chat-conv-item chat-conv-card chat-conv-item--unread'
                        : 'chat-conv-item chat-conv-card'
                    }
                    accessibility-element
                    accessibility-label={display.title}
                    bindtap={() => {
                      setListError(null);
                      setSelectedConversationId(conv.id);
                    }}
                  >
                    <view className="chat-avatar-wrap">
                      {convAvatar && !failedImages[convImgKey] ? (
                        <image
                          className="chat-avatar"
                          src={convAvatar}
                          mode="aspectFill"
                          binderror={() => handleImageError(convImgKey)}
                        />
                      ) : (
                        <view
                          className={
                            isGroup
                              ? 'chat-avatar chat-avatar--group'
                              : 'chat-avatar chat-avatar--fallback'
                          }
                        >
                          <text className="chat-avatar-text">{display.initials}</text>
                        </view>
                      )}
                      {!isGroup && convPeerPresence?.isOnline && (
                        <view
                          className="chat-online-dot"
                          accessibility-label={t('chat.onlineA11y')}
                        />
                      )}
                    </view>

                    <view className="chat-conv-body">
                      <view className="chat-conv-top-row">
                        <view className="chat-conv-title-group">
                          <text className="chat-conv-title" text-maxline="1">
                            {display.title}
                          </text>
                          {isGroup && (
                            <view className="chat-kind-pill">
                              <text className="chat-kind-pill-text">
                                {t('chat.membersCount', { count: conv.memberCount })}
                              </text>
                            </view>
                          )}
                        </view>
                        {!!timeLabel && <text className="chat-conv-time">{timeLabel}</text>}
                      </view>

                      <view className="chat-conv-bottom-row">
                        <text
                          className={
                            conv.unreadCount > 0
                              ? 'chat-conv-preview chat-conv-preview--unread'
                              : 'chat-conv-preview'
                          }
                          text-maxline="1"
                        >
                          {conv.lastMessagePreview
                            ? localizeStickerPreview(
                                conv.lastMessagePreview,
                                locale,
                                stickerPacks,
                                (label) => t('chat.stickerPreview', { label }),
                              )
                            : t('chat.emptyMessages')}
                        </text>

                        {conv.unreadCount > 0 && (
                          <view className="chat-unread-badge">
                            <text className="chat-unread-badge-text">{unreadText}</text>
                          </view>
                        )}
                      </view>
                    </view>
                  </view>
                );
              })}
            </view>
          )}
        </view>
      </scroll-view>

      {newGroupOpen && (
        <view className="chat-sheet-overlay">
          <view className="chat-sheet-backdrop" bindtap={closeNewGroupSheet} />
          <view className="chat-sheet-card" catchtap={() => {}}>
            <view
              className="chat-sheet-grabber-area"
              bindtouchstart={newGroupSwipe.onTouchStart}
              bindtouchmove={newGroupSwipe.onTouchMove}
              bindtouchend={newGroupSwipe.onTouchEnd}
            >
              <view className="chat-sheet-grabber" />
            </view>

            <view className="chat-sheet-header">
              <text className="chat-sheet-title" text-maxline="1">
                {t('chat.createGroup')}
              </text>
              <view
                className="chat-sheet-close-btn"
                accessibility-element
                accessibility-label={t('header.close')}
                bindtap={closeNewGroupSheet}
              >
                <NavIcon name="close" size={18} color={primaryIconColor} />
              </view>
            </view>

            <scroll-view className="chat-sheet-scroll" scroll-orientation="vertical">
              <view className="chat-sheet-body">
                <LynxInput
                  id="chat-new-group-name"
                  value={newGroupTitle}
                  onChange={setNewGroupTitle}
                  placeholder={t('chat.groupNamePlaceholder')}
                  maxLength={80}
                  clearable
                />

                <text className="chat-panel-label">
                  {`${t('chat.selectMembers')} (${newGroupSelectedUsers.length + 1}/${MAX_GROUP_MEMBERS})`}
                </text>

                <LynxInput
                  id="chat-new-group-member-search"
                  value={newGroupMemberSearch}
                  onChange={setNewGroupMemberSearch}
                  placeholder={t('chat.searchUsersPlaceholder')}
                  confirmType="search"
                  clearable
                />

                {newGroupSelectedUsers.length > 0 && (
                  <view className="chat-selected-chips-strip">
                    {newGroupSelectedUsers.map((user) => (
                      <view
                        key={`ng-sel-${user.id}`}
                        className="chat-member-chip chat-member-chip--selected"
                        accessibility-element
                        accessibility-label={user.fullName || user.username}
                        bindtap={() => handleRemoveNewGroupMember(user.id)}
                      >
                        <text className="chat-member-name" text-maxline="1">
                          {user.fullName || `@${user.username}`}
                        </text>
                        <NavIcon name="close" size={13} color={primaryIconColor} />
                      </view>
                    ))}
                  </view>
                )}

                {directoryLoading && newGroupCandidates.length === 0 ? (
                  <text className="muted-text">{t('common.loading')}</text>
                ) : newGroupCandidates.length === 0 ? (
                  <text className="muted-text">{t('common.empty')}</text>
                ) : (
                  <view className="chat-candidate-list">
                    {newGroupCandidates.map((user) => {
                      const selected = newGroupSelectedIdSet.has(user.id);
                      const atLimit =
                        !selected && newGroupSelectedUsers.length + 1 >= MAX_GROUP_MEMBERS;
                      const candAvatar = resolveMediaUrl(user.avatarUrl);
                      const candImgKey = `ng-cand-${user.id}`;
                      const candInitials = getAuthorInitials(user.fullName, user.username);

                      return (
                        <view
                          key={user.id}
                          className={
                            selected
                              ? 'chat-candidate-row chat-candidate-row--selected'
                              : atLimit
                                ? 'chat-candidate-row chat-candidate-row--disabled'
                                : 'chat-candidate-row'
                          }
                          accessibility-element
                          accessibility-label={user.fullName || user.username}
                          bindtap={() => {
                            if (!atLimit) {
                              handleToggleNewGroupMember(user);
                            }
                          }}
                        >
                          {candAvatar && !failedImages[candImgKey] ? (
                            <image
                              className="chat-avatar chat-avatar--xs"
                              src={candAvatar}
                              mode="aspectFill"
                              binderror={() => handleImageError(candImgKey)}
                            />
                          ) : (
                            <view className="chat-avatar chat-avatar--xs chat-avatar--fallback">
                              <text className="chat-avatar-text chat-avatar-text--xs">
                                {candInitials}
                              </text>
                            </view>
                          )}

                          <view className="chat-member-roster-meta">
                            <text className="chat-member-roster-name" text-maxline="1">
                              {user.fullName || user.username}
                            </text>
                            <text className="chat-member-roster-handle" text-maxline="1">
                              {`@${user.username}`}
                            </text>
                          </view>

                          <view
                            className={
                              selected
                                ? 'chat-check-box chat-check-box--checked'
                                : 'chat-check-box'
                            }
                          >
                            {selected && <NavIcon name="check" size={14} color="#ffffff" />}
                          </view>
                        </view>
                      );
                    })}
                  </view>
                )}

                {!!newGroupError && (
                  <view className="status-banner status-banner--error">
                    <text className="status-banner-text status-banner-text--error">
                      {newGroupError}
                    </text>
                  </view>
                )}
              </view>
            </scroll-view>

            <view className="chat-sheet-footer">
              <view
                className="chat-secondary-btn"
                accessibility-element
                accessibility-label={t('common.cancel')}
                bindtap={closeNewGroupSheet}
              >
                <text className="chat-secondary-btn-text">{t('common.cancel')}</text>
              </view>
              <view
                className={
                  newGroupSubmitting
                    ? 'btn-primary chat-compact-primary btn-primary--disabled'
                    : 'btn-primary chat-compact-primary'
                }
                accessibility-element
                accessibility-label={t('chat.createGroup')}
                bindtap={() => {
                  void handleCreateGroup();
                }}
              >
                <text className="btn-primary-text">
                  {newGroupSubmitting ? t('chat.creatingGroup') : t('chat.createGroup')}
                </text>
              </view>
            </view>
          </view>
        </view>
      )}
    </view>
  );
}
