import {
  isOptimisticChatMessageId,
  isOptimisticStickerMessageId,
  isOptimisticTextMessageId,
} from '../../lib/chatStickers';
import type { IChatConversation, IChatMessage } from '../../types/models';

export function sortConversations(list: IChatConversation[]): IChatConversation[] {
  'background only';
  return [...list].sort((a, b) => {
    const timeA = Date.parse(a.lastMessageAt || a.updatedAt || a.createdAt || '') || 0;
    const timeB = Date.parse(b.lastMessageAt || b.updatedAt || b.createdAt || '') || 0;
    if (timeB !== timeA) {
      return timeB - timeA;
    }
    return b.id.localeCompare(a.id);
  });
}

export function mergeConversationList(
  prev: IChatConversation[],
  incoming: IChatConversation,
): IChatConversation[] {
  'background only';
  if (!incoming.id) {
    return prev;
  }
  const rest = prev.filter((item) => item.id !== incoming.id);
  return sortConversations([incoming, ...rest]);
}

export function mergeMessagesChronologically(
  existing: IChatMessage[],
  incoming: IChatMessage[],
): IChatMessage[] {
  'background only';
  const byId = new Map<string, IChatMessage>();
  for (const msg of existing) {
    if (msg.id) {
      byId.set(msg.id, msg);
    }
  }
  for (const msg of incoming) {
    if (msg.id) {
      byId.set(msg.id, msg);
    }
  }
  return Array.from(byId.values()).sort((a, b) => {
    const timeA = Date.parse(a.createdAt || '') || 0;
    const timeB = Date.parse(b.createdAt || '') || 0;
    if (timeA !== timeB) {
      return timeA - timeB;
    }
    return a.id.localeCompare(b.id);
  });
}

export function mergeMessageList(prev: IChatMessage[], incoming: IChatMessage): IChatMessage[] {
  'background only';
  if (!incoming.id) {
    return prev;
  }
  return mergeMessagesChronologically(prev, [incoming]);
}

function preserveExistingReactions(
  existing: IChatMessage | undefined,
  incoming: IChatMessage,
): IChatMessage {
  'background only';
  let result = incoming;
  if (
    existing &&
    (existing.reactions?.length ?? 0) > 0 &&
    !(result.reactions && result.reactions.length > 0)
  ) {
    result = { ...result, reactions: existing.reactions };
  }
  if (
    existing &&
    existing.replyTo &&
    !result.replyTo &&
    (!result.replyToMessageId || result.replyToMessageId === existing.replyTo.id)
  ) {
    result = {
      ...result,
      replyToMessageId:
        result.replyToMessageId || existing.replyToMessageId || existing.replyTo.id,
      replyTo: existing.replyTo,
    };
  }
  return result;
}

export function replaceOptimisticMessageInList(
  prev: IChatMessage[],
  optimisticId: string,
  realMessage: IChatMessage,
): IChatMessage[] {
  'background only';
  if (!realMessage.id) {
    return prev;
  }
  const existingRealIdx = prev.findIndex((msg) => msg.id === realMessage.id);
  const optIdx = optimisticId ? prev.findIndex((msg) => msg.id === optimisticId) : -1;
  const optMsg = optIdx !== -1 ? prev[optIdx] : undefined;

  if (existingRealIdx !== -1) {
    const mergedReal = preserveExistingReactions(
      prev[existingRealIdx],
      preserveExistingReactions(optMsg, realMessage),
    );
    return prev
      .map((msg, idx) => (idx === existingRealIdx ? mergedReal : msg))
      .filter((msg) => !optimisticId || msg.id !== optimisticId);
  }

  if (optIdx !== -1) {
    const mergedReal = preserveExistingReactions(optMsg, realMessage);
    return prev.map((msg, idx) => (idx === optIdx ? mergedReal : msg));
  }

  return mergeMessageList(prev, realMessage);
}

export function reconcileIncomingMessage(
  prev: IChatMessage[],
  incoming: IChatMessage,
  currentUserId: string | null,
): IChatMessage[] {
  'background only';
  if (!incoming.id) {
    return prev;
  }

  const existingIdx = prev.findIndex((msg) => msg.id === incoming.id);
  if (existingIdx !== -1) {
    const merged = preserveExistingReactions(prev[existingIdx], incoming);
    return prev.map((msg, idx) => (idx === existingIdx ? merged : msg));
  }

  if (
    !isOptimisticChatMessageId(incoming.id) &&
    incoming.sticker &&
    currentUserId &&
    incoming.sender.id === currentUserId
  ) {
    const incomingPackId = incoming.sticker.packId;
    const incomingStickerId = incoming.sticker.id;
    const optIdx = prev.findIndex(
      (msg) =>
        isOptimisticStickerMessageId(msg.id) &&
        msg.sender.id === currentUserId &&
        msg.sticker?.packId === incomingPackId &&
        msg.sticker?.id === incomingStickerId,
    );
    if (optIdx !== -1) {
      const merged = preserveExistingReactions(prev[optIdx], incoming);
      return prev.map((msg, idx) => (idx === optIdx ? merged : msg));
    }
  }

  if (
    !isOptimisticChatMessageId(incoming.id) &&
    !incoming.sticker &&
    incoming.content &&
    currentUserId &&
    incoming.sender.id === currentUserId
  ) {
    const incomingReplyId = incoming.replyToMessageId || incoming.replyTo?.id || '';
    const optIdx = prev.findIndex(
      (msg) =>
        isOptimisticTextMessageId(msg.id) &&
        msg.sender.id === currentUserId &&
        msg.content === incoming.content &&
        (msg.replyToMessageId || msg.replyTo?.id || '') === incomingReplyId,
    );
    if (optIdx !== -1) {
      const merged = preserveExistingReactions(prev[optIdx], incoming);
      return prev.map((msg, idx) => (idx === optIdx ? merged : msg));
    }
  }

  return mergeMessageList(prev, incoming);
}

export function mergeMessagesWithOptimisticReconciliation(
  existing: IChatMessage[],
  incoming: IChatMessage[],
  currentUserId: string | null,
): IChatMessage[] {
  'background only';
  if (!currentUserId || !existing.some((msg) => isOptimisticChatMessageId(msg.id))) {
    return mergeMessagesChronologically(existing, incoming);
  }

  const existingIds = new Set(existing.map((msg) => msg.id));
  const consumedOptimisticIds = new Set<string>();
  const latestExistingRealTs = existing.reduce((maxTs, msg) => {
    if (isOptimisticChatMessageId(msg.id)) {
      return maxTs;
    }
    const ts = Date.parse(msg.createdAt || '') || 0;
    return ts > maxTs ? ts : maxTs;
  }, 0);

  for (const msg of incoming) {
    if (
      !msg.id ||
      existingIds.has(msg.id) ||
      isOptimisticChatMessageId(msg.id) ||
      msg.sender.id !== currentUserId
    ) {
      continue;
    }
    const msgTs = Date.parse(msg.createdAt || '') || 0;
    const match = existing.find((candidate) => {
      if (consumedOptimisticIds.has(candidate.id) || candidate.sender.id !== currentUserId) {
        return false;
      }
      const matchesSticker =
        Boolean(msg.sticker) &&
        isOptimisticStickerMessageId(candidate.id) &&
        candidate.sticker?.packId === msg.sticker?.packId &&
        candidate.sticker?.id === msg.sticker?.id;
      const matchesText =
        !msg.sticker &&
        Boolean(msg.content) &&
        isOptimisticTextMessageId(candidate.id) &&
        candidate.content === msg.content &&
        (candidate.replyToMessageId || candidate.replyTo?.id || '') ===
          (msg.replyToMessageId || msg.replyTo?.id || '');
      if (!matchesSticker && !matchesText) {
        return false;
      }
      if (latestExistingRealTs > 0 && msgTs >= latestExistingRealTs) {
        return true;
      }
      const optTs = Date.parse(candidate.createdAt || '') || 0;
      return optTs > 0 && msgTs > 0 && Math.abs(msgTs - optTs) <= 120_000;
    });
    if (match) {
      consumedOptimisticIds.add(match.id);
    }
  }

  const remainingExisting =
    consumedOptimisticIds.size > 0
      ? existing.filter((msg) => !consumedOptimisticIds.has(msg.id))
      : existing;
  return mergeMessagesChronologically(remainingExisting, incoming);
}
