import { getLynxRuntime } from '../../api/client';
import type { ICommentItem, IPostItem, IReplyToUser } from '../../types/models';

export type DetailErrorKind = 'not_found' | 'load_error' | null;
export type CommentSortMode = 'newest' | 'oldest';

export const MAX_COMMENT_LENGTH = 2000;
export const CHAR_COUNTER_THRESHOLD = 1500;
export const EDITED_THRESHOLD_MS = 2000;

export interface ReplyTargetState {
  rootParentId: string;
  replyToCommentId: string;
  replyToUser: IReplyToUser;
}

export interface CommentTextSegment {
  text: string;
  isMention: boolean;
}

export function countCommentTree(comments: ICommentItem[]): number {
  return comments.reduce((sum, item) => sum + 1 + (item.replies?.length ?? 0), 0);
}

export function isEditedComment(createdAt?: string, updatedAt?: string): boolean {
  if (!createdAt || !updatedAt || createdAt === updatedAt) {
    return false;
  }
  const createdMs = Date.parse(createdAt);
  const updatedMs = Date.parse(updatedAt);
  if (!Number.isFinite(createdMs) || !Number.isFinite(updatedMs)) {
    return false;
  }
  return updatedMs - createdMs > EDITED_THRESHOLD_MS;
}

export function mergeCommentCreated(
  list: ICommentItem[],
  incoming: ICommentItem,
  viewerUserId: string | null,
  fromSelfHttp: boolean,
): ICommentItem[] {
  if (!incoming.id) {
    return list;
  }
  const resolvedIsOwner = fromSelfHttp
    ? true
    : Boolean(viewerUserId && incoming.author.id === viewerUserId);
  const resolvedHasLiked = fromSelfHttp ? incoming.hasLiked : false;

  if (!incoming.parentId) {
    const existingIndex = list.findIndex((c) => c.id === incoming.id);
    if (existingIndex >= 0) {
      return list.map((c) =>
        c.id === incoming.id
          ? {
              ...incoming,
              hasLiked: c.hasLiked,
              isOwner: c.isOwner || resolvedIsOwner,
              replies: c.replies,
            }
          : c,
      );
    }
    return [
      ...list,
      {
        ...incoming,
        hasLiked: resolvedHasLiked,
        isOwner: resolvedIsOwner,
        replies: incoming.replies ?? [],
      },
    ];
  }

  return list.map((parent) => {
    if (parent.id !== incoming.parentId) {
      return parent;
    }
    const existingReplies = parent.replies ?? [];
    const exists = existingReplies.some((r) => r.id === incoming.id);
    if (exists) {
      return {
        ...parent,
        replies: existingReplies.map((r) =>
          r.id === incoming.id
            ? {
                ...incoming,
                hasLiked: r.hasLiked,
                isOwner: r.isOwner || resolvedIsOwner,
                replies: [],
              }
            : r,
        ),
      };
    }
    return {
      ...parent,
      replies: [
        ...existingReplies,
        {
          ...incoming,
          hasLiked: resolvedHasLiked,
          isOwner: resolvedIsOwner,
          replies: [],
        },
      ],
    };
  });
}

export function mergeCommentUpdated(
  list: ICommentItem[],
  incoming: ICommentItem,
): ICommentItem[] {
  if (!incoming.id) {
    return list;
  }
  return list.map((item) => {
    if (item.id === incoming.id) {
      return {
        ...item,
        content: incoming.content,
        mentionedUsernames: incoming.mentionedUsernames,
        updatedAt: incoming.updatedAt || item.updatedAt,
      };
    }
    if (item.replies.length > 0) {
      return {
        ...item,
        replies: item.replies.map((reply) =>
          reply.id === incoming.id
            ? {
                ...reply,
                content: incoming.content,
                mentionedUsernames: incoming.mentionedUsernames,
                updatedAt: incoming.updatedAt || reply.updatedAt,
              }
            : reply,
        ),
      };
    }
    return item;
  });
}

export function mergeCommentDeleted(list: ICommentItem[], deletedIds: string[]): ICommentItem[] {
  if (deletedIds.length === 0) {
    return list;
  }
  const idSet = new Set(deletedIds);
  return list
    .filter((item) => !idSet.has(item.id))
    .map((item) => ({
      ...item,
      replies: item.replies.filter((reply) => !idSet.has(reply.id)),
    }));
}

export function mergeCommentLiked(
  list: ICommentItem[],
  commentId: string,
  likeCount: number,
  hasLikedOverride?: boolean,
): ICommentItem[] {
  return list.map((item) => {
    if (item.id === commentId) {
      return {
        ...item,
        likeCount,
        hasLiked: hasLikedOverride !== undefined ? hasLikedOverride : item.hasLiked,
      };
    }
    if (item.replies.length > 0) {
      return {
        ...item,
        replies: item.replies.map((reply) =>
          reply.id === commentId
            ? {
                ...reply,
                likeCount,
                hasLiked: hasLikedOverride !== undefined ? hasLikedOverride : reply.hasLiked,
              }
            : reply,
        ),
      };
    }
    return item;
  });
}

export function parseCommentMentionSegments(content: string): CommentTextSegment[] {
  const segments: CommentTextSegment[] = [];
  const pushPlain = (text: string) => {
    if (!text) {
      return;
    }
    const prev = segments[segments.length - 1];
    if (prev && !prev.isMention) {
      prev.text += text;
    } else {
      segments.push({ text, isMention: false });
    }
  };

  const mentionRegex = /(^|[^\w])@([A-Za-z0-9_.-]{1,40})/g;
  let cursor = 0;
  let match: RegExpExecArray | null = mentionRegex.exec(content);

  while (match !== null) {
    const prefix = match[1] ?? '';
    const rawHandle = match[2] ?? '';
    const trimmedHandle = rawHandle.replace(/\.+$/, '');
    const matchStart = match.index;
    const matchEnd = matchStart + match[0].length;

    if (!trimmedHandle) {
      pushPlain(content.slice(cursor, matchEnd));
      cursor = matchEnd;
    } else {
      const trailingDotCount = rawHandle.length - trimmedHandle.length;
      const mentionEnd = matchEnd - trailingDotCount;

      pushPlain(content.slice(cursor, matchStart) + prefix);
      segments.push({ text: `@${trimmedHandle}`, isMention: true });
      cursor = mentionEnd;
      if (trailingDotCount > 0) {
        mentionRegex.lastIndex = mentionEnd;
      }
    }

    match = mentionRegex.exec(content);
  }

  if (cursor < content.length) {
    pushPlain(content.slice(cursor));
  }

  return segments;
}

export function hasCommentInTree(comments: ICommentItem[], targetId: string): boolean {
  for (const item of comments) {
    if (item.id === targetId) {
      return true;
    }
    if (item.replies.some((reply) => reply.id === targetId)) {
      return true;
    }
  }
  return false;
}

export function scrollToDomId(domId: string): void {
  'background only';
  try {
    const lynxRuntime = getLynxRuntime() as {
      createSelectorQuery?: () => {
        select: (selector: string) => {
          invoke: (args: { method: string; params: Record<string, unknown> }) => {
            exec: () => void;
          };
        };
      };
    } | null;
    if (typeof lynxRuntime?.createSelectorQuery === 'function') {
      lynxRuntime
        .createSelectorQuery()
        .select(`#${domId}`)
        .invoke({
          method: 'scrollIntoView',
          params: { scrollIntoViewOptions: { behavior: 'smooth', block: 'center' } },
        })
        .exec();
    }
  } catch {
    // Ignore when SelectorQuery is unavailable
  }
  try {
    if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      document.getElementById(domId)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    }
  } catch {
    // Ignore when DOM scrollIntoView is unavailable
  }
}

export function mergePostWithSeed(
  fresh: IPostItem,
  seedPost: IPostItem | undefined,
  slugOrTitle: string,
): IPostItem {
  return {
    ...fresh,
    title: fresh.title || seedPost?.title || slugOrTitle,
    description: fresh.description || seedPost?.description || '',
    content: fresh.content || seedPost?.content || '',
    image: fresh.image || seedPost?.image || '',
    ...(fresh.rawImage || (!fresh.image && seedPost?.rawImage)
      ? { rawImage: fresh.rawImage ?? seedPost?.rawImage }
      : {}),
    ...(fresh.defaultLocale ?? seedPost?.defaultLocale
      ? { defaultLocale: fresh.defaultLocale ?? seedPost?.defaultLocale }
      : {}),
    ...(fresh.availableLocales ?? seedPost?.availableLocales
      ? { availableLocales: fresh.availableLocales ?? seedPost?.availableLocales }
      : {}),
    ...(fresh.translations ?? seedPost?.translations
      ? { translations: fresh.translations ?? seedPost?.translations }
      : {}),
    categories:
      fresh.categories.length > 0 ? fresh.categories : (seedPost?.categories ?? []),
    createdAt: fresh.createdAt || seedPost?.createdAt || '',
    updatedAt: fresh.updatedAt || seedPost?.updatedAt,
    user_id: fresh.user_id || seedPost?.user_id,
    author: fresh.author || seedPost?.author,
    authorProfile: fresh.authorProfile ?? seedPost?.authorProfile,
  };
}
