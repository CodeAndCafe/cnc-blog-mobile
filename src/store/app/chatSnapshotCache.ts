import {
  getAuthScope,
  getBaseScope,
  readPersistedStringAsync,
  removePersistedString,
  writePersistedString,
} from '../../api/postCache';
import { getApiBaseUrl } from '../../api/runtime';
import { isOptimisticChatMessageId } from '../../lib/chatStickers';
import type { IChatConversation, IChatMessage } from '../../types/models';

export const CHAT_SNAPSHOT_MAX_AGE_MS = 7 * 24 * 60 * 60_000;
export const CHAT_SNAPSHOT_SAVE_DEBOUNCE_MS = 1_500;
// Stays below the 120,000-character limit of the host `cache.set` bridge.
export const CHAT_SNAPSHOT_MAX_CHARS = 110_000;
const MAX_CONVERSATIONS = 30;
const MAX_THREADS = 8;
const MAX_MESSAGES_PER_THREAD = 30;

// Presence is only meaningful live, so it is never restored from disk.
const VOLATILE_KEYS = new Set(['isOnline', 'lastSeenAt', 'onlineClients']);

export interface ChatSnapshot {
  conversations: IChatConversation[];
  totalUnread: number;
  messages: Record<string, IChatMessage[]>;
}

interface ChatSnapshotEnvelope extends ChatSnapshot {
  v: 1;
  savedAt: number;
}

function snapshotKey(token: string): string {
  return `chat_${getBaseScope(getApiBaseUrl())}_${getAuthScope(token)}`;
}

export function serializeChatSnapshot(snapshot: ChatSnapshot, savedAt: number): string | null {
  'background only';
  let conversations = snapshot.conversations.slice(0, MAX_CONVERSATIONS);
  let threads = conversations
    .filter((conv) => (snapshot.messages[conv.id]?.length ?? 0) > 0)
    .slice(0, MAX_THREADS)
    .map((conv): [string, IChatMessage[]] => [
      conv.id,
      snapshot.messages[conv.id]
        .filter((msg) => !isOptimisticChatMessageId(msg.id))
        .slice(-MAX_MESSAGES_PER_THREAD),
    ]);

  while (conversations.length > 0) {
    const envelope: ChatSnapshotEnvelope = {
      v: 1,
      savedAt,
      conversations,
      totalUnread: snapshot.totalUnread,
      messages: Object.fromEntries(threads),
    };
    const raw = JSON.stringify(envelope, (key: string, value: unknown) =>
      VOLATILE_KEYS.has(key) ? undefined : value,
    );
    if (raw.length <= CHAT_SNAPSHOT_MAX_CHARS) {
      return raw;
    }
    // Drop the least recent threads first, then the least recent conversations.
    if (threads.length > 0) {
      threads = threads.slice(0, -1);
    } else {
      conversations = conversations.slice(0, Math.floor(conversations.length / 2));
    }
  }
  return null;
}

export function parseChatSnapshot(raw: string | null, now: number): ChatSnapshot | null {
  'background only';
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<ChatSnapshotEnvelope> | null;
    if (
      !parsed ||
      parsed.v !== 1 ||
      typeof parsed.savedAt !== 'number' ||
      now < parsed.savedAt ||
      now - parsed.savedAt > CHAT_SNAPSHOT_MAX_AGE_MS ||
      !Array.isArray(parsed.conversations) ||
      !parsed.messages ||
      typeof parsed.messages !== 'object'
    ) {
      return null;
    }
    return {
      conversations: parsed.conversations,
      totalUnread: typeof parsed.totalUnread === 'number' ? parsed.totalUnread : 0,
      messages: parsed.messages,
    };
  } catch {
    return null;
  }
}

export async function readChatSnapshot(token: string): Promise<ChatSnapshot | null> {
  'background only';
  return parseChatSnapshot(await readPersistedStringAsync(snapshotKey(token)), Date.now());
}

export function writeChatSnapshot(token: string, snapshot: ChatSnapshot): void {
  'background only';
  const raw = serializeChatSnapshot(snapshot, Date.now());
  if (raw) {
    writePersistedString(snapshotKey(token), raw);
  }
}

/** Removes the user's messages from the device. Called on logout. */
export function clearChatSnapshot(token: string): void {
  'background only';
  removePersistedString(snapshotKey(token));
}

/**
 * Drops cached history that does not connect to a fresh latest page. Without this, a thread
 * that received more than one page of messages while the app was closed would show a silent gap.
 */
export function dropDisconnectedHistory(
  existing: IChatMessage[],
  latestPage: IChatMessage[],
  hasMore: boolean,
): IChatMessage[] {
  'background only';
  if (!hasMore || latestPage.length === 0) {
    return existing;
  }
  const pageIds = new Set(latestPage.map((msg) => msg.id));
  if (existing.some((msg) => pageIds.has(msg.id))) {
    return existing;
  }
  const oldestTs = Date.parse(latestPage[0].createdAt) || 0;
  return existing.filter(
    (msg) =>
      isOptimisticChatMessageId(msg.id) || (Date.parse(msg.createdAt) || 0) >= oldestTs,
  );
}
