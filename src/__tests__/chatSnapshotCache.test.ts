import { describe, expect, it } from 'vitest';

import {
  CHAT_SNAPSHOT_MAX_AGE_MS,
  CHAT_SNAPSHOT_MAX_CHARS,
  dropDisconnectedHistory,
  parseChatSnapshot,
  serializeChatSnapshot,
} from '../store/app/chatSnapshotCache';
import { normalizeChatConversation, normalizeChatMessage } from '../api/chatNormalizers';

const conv = (id: string, memberCount = 2) =>
  normalizeChatConversation({
    id,
    kind: 'group',
    title: id,
    members: Array.from({ length: memberCount }, (_, i) => ({
      id: `u${i}`,
      username: `user${i}`,
      fullName: `User number ${i}`,
      avatarUrl: `https://cdn.example.com/avatars/${'x'.repeat(80)}${i}.png`,
      role: 'member',
      isOnline: true,
      lastSeenAt: null,
      onlineClients: ['web'],
    })),
  });
const msg = (id: string, second: number, content = 'hi') =>
  normalizeChatMessage({
    id,
    conversationId: 'c1',
    content,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString(),
  });

describe('chat snapshot', () => {
  it('round-trips the list and messages without stale presence', () => {
    const raw = serializeChatSnapshot(
      { conversations: [conv('c1')], totalUnread: 3, messages: { c1: [msg('m1', 1)] } },
      1000,
    );
    const snapshot = parseChatSnapshot(raw, 2000);
    expect(snapshot?.totalUnread).toBe(3);
    expect(snapshot?.messages.c1.map((m) => m.id)).toEqual(['m1']);
    expect(snapshot?.conversations[0].members[0].isOnline).toBeUndefined();
  });

  it('rejects expired and malformed snapshots', () => {
    const raw = serializeChatSnapshot(
      { conversations: [conv('c1')], totalUnread: 0, messages: {} },
      1000,
    );
    expect(parseChatSnapshot(raw, 1001 + CHAT_SNAPSHOT_MAX_AGE_MS)).toBeNull();
    expect(parseChatSnapshot('{broken', 2000)).toBeNull();
    expect(parseChatSnapshot(null, 2000)).toBeNull();
  });

  it('shrinks to the storage limit and keeps the most recent conversation', () => {
    const conversations = Array.from({ length: 30 }, (_, i) => conv(`c${i}`, 50));
    const messages = Object.fromEntries(
      conversations.map((c) => [
        c.id,
        Array.from({ length: 50 }, (_, i) => msg(`${c.id}-${i}`, i, 'y'.repeat(1000))),
      ]),
    );
    const raw = serializeChatSnapshot({ conversations, totalUnread: 0, messages }, 1000);
    expect(raw!.length).toBeLessThanOrEqual(CHAT_SNAPSHOT_MAX_CHARS);
    expect(parseChatSnapshot(raw, 2000)?.conversations[0].id).toBe('c0');
  });
});

describe('dropDisconnectedHistory', () => {
  const cached = [msg('m1', 1), msg('m2', 2)];

  it('drops cached messages when more than one page arrived since', () => {
    expect(dropDisconnectedHistory(cached, [msg('m8', 8), msg('m9', 9)], true)).toEqual([]);
  });

  it('keeps cached messages that overlap the page or when the page is complete', () => {
    expect(dropDisconnectedHistory(cached, [msg('m2', 2), msg('m3', 3)], true)).toBe(cached);
    expect(dropDisconnectedHistory(cached, [msg('m8', 8)], false)).toBe(cached);
  });

  it('keeps messages newer than the page', () => {
    const live = msg('m10', 10);
    expect(dropDisconnectedHistory([...cached, live], [msg('m8', 8)], true)).toEqual([live]);
  });
});
