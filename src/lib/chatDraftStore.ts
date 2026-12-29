import type { IChatReplyPreview } from '../types/models';
import type { EmojiCategoryId } from './emojiCatalog';
import {
  getNativeStorageItem,
  hydrateNativeStorageKey,
  removeNativeStorageItem,
  resetNativeStorageForTest,
  setNativeStorageItem,
} from './nativeStorage';

export const CHAT_DRAFTS_STORAGE_KEY = 'chat_drafts_v1';
export const CHAT_PICKER_STATE_STORAGE_KEY = 'chat_picker_state_v1';
const MAX_STORED_CONVERSATION_DRAFTS = 48;

export interface ChatConversationDraft {
  text: string;
  replyingTo: IChatReplyPreview | null;
  updatedAt: number;
}

export interface PersistedPickerState {
  tab: 'emoji' | 'sticker';
  emojiCategory: EmojiCategoryId;
  stickerPackId: string;
  emojiScrollTop: number;
  stickerScrollTop: number;
}

const DEFAULT_PICKER_STATE: PersistedPickerState = {
  tab: 'emoji',
  emojiCategory: 'smileys',
  stickerPackId: 'capybara',
  emojiScrollTop: 0,
  stickerScrollTop: 0,
};

let draftsCache: Record<string, ChatConversationDraft> | null = null;
let pickerStateCache: PersistedPickerState | null = null;

function sanitizeReplyPreview(raw: unknown): IChatReplyPreview | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const rec = raw as Partial<IChatReplyPreview>;
  if (typeof rec.id !== 'string' || !rec.id.trim()) {
    return null;
  }
  if (!rec.sender || typeof rec.sender !== 'object') {
    return null;
  }
  return {
    id: rec.id.trim(),
    sender: {
      id: typeof rec.sender.id === 'string' ? rec.sender.id : '',
      username: typeof rec.sender.username === 'string' ? rec.sender.username : '',
      fullName: typeof rec.sender.fullName === 'string' ? rec.sender.fullName : '',
      avatarUrl: typeof rec.sender.avatarUrl === 'string' ? rec.sender.avatarUrl : '',
      ...(typeof rec.sender.nickname === 'string' && rec.sender.nickname.trim()
        ? { nickname: rec.sender.nickname.trim() }
        : {}),
    },
    content: typeof rec.content === 'string' ? rec.content : '',
    createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : '',
    ...(rec.sticker ? { sticker: rec.sticker } : {}),
    ...(typeof rec.sharedPostTitle === 'string' ? { sharedPostTitle: rec.sharedPostTitle } : {}),
    ...(typeof rec.attachmentCount === 'number' ? { attachmentCount: rec.attachmentCount } : {}),
    ...(rec.firstAttachment ? { firstAttachment: rec.firstAttachment } : {}),
  };
}

function parseDraftsMap(raw: string | null): Record<string, ChatConversationDraft> {
  if (!raw) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const result: Record<string, ChatConversationDraft> = {};
    for (const [convId, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!convId.trim() || !entry || typeof entry !== 'object') {
        continue;
      }
      const rec = entry as Record<string, unknown>;
      const text = typeof rec.text === 'string' ? rec.text : '';
      const replyingTo = sanitizeReplyPreview(rec.replyingTo);
      if (!text && !replyingTo) {
        continue;
      }
      const updatedAt =
        typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt)
          ? rec.updatedAt
          : Date.now();
      result[convId] = { text, replyingTo, updatedAt };
    }
    return result;
  } catch {
    return {};
  }
}

function ensureDraftsLoaded(): Record<string, ChatConversationDraft> {
  'background only';
  const raw = getNativeStorageItem(CHAT_DRAFTS_STORAGE_KEY);
  if (raw === null) {
    draftsCache = {};
    return draftsCache;
  }
  if (draftsCache === null) {
    draftsCache = parseDraftsMap(raw);
  }
  return draftsCache;
}

function persistDraftsMap(map: Record<string, ChatConversationDraft>): void {
  'background only';
  const entries = Object.entries(map);
  if (entries.length === 0) {
    removeNativeStorageItem(CHAT_DRAFTS_STORAGE_KEY);
    return;
  }
  if (entries.length > MAX_STORED_CONVERSATION_DRAFTS) {
    entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
    const trimmed = Object.fromEntries(entries.slice(0, MAX_STORED_CONVERSATION_DRAFTS));
    draftsCache = trimmed;
    setNativeStorageItem(CHAT_DRAFTS_STORAGE_KEY, JSON.stringify(trimmed));
    return;
  }
  setNativeStorageItem(CHAT_DRAFTS_STORAGE_KEY, JSON.stringify(map));
}

export function getConversationDraft(conversationId: string): ChatConversationDraft {
  'background only';
  const cleanId = conversationId.trim();
  if (!cleanId) {
    return { text: '', replyingTo: null, updatedAt: 0 };
  }
  const map = ensureDraftsLoaded();
  const entry = map[cleanId];
  if (!entry) {
    return { text: '', replyingTo: null, updatedAt: 0 };
  }
  return {
    text: entry.text,
    replyingTo: entry.replyingTo,
    updatedAt: entry.updatedAt,
  };
}

export function setConversationDraftText(conversationId: string, text: string): void {
  'background only';
  const cleanId = conversationId.trim();
  if (!cleanId) {
    return;
  }
  const map = ensureDraftsLoaded();
  const prev = map[cleanId];
  const replyingTo = prev?.replyingTo ?? null;
  if (!text && !replyingTo) {
    if (prev) {
      delete map[cleanId];
      persistDraftsMap(map);
    }
    return;
  }
  map[cleanId] = {
    text,
    replyingTo,
    updatedAt: Date.now(),
  };
  persistDraftsMap(map);
}

export function setConversationDraftQuote(
  conversationId: string,
  replyingTo: IChatReplyPreview | null,
): void {
  'background only';
  const cleanId = conversationId.trim();
  if (!cleanId) {
    return;
  }
  const map = ensureDraftsLoaded();
  const prev = map[cleanId];
  const text = prev?.text ?? '';
  if (!text && !replyingTo) {
    if (prev) {
      delete map[cleanId];
      persistDraftsMap(map);
    }
    return;
  }
  map[cleanId] = {
    text,
    replyingTo,
    updatedAt: Date.now(),
  };
  persistDraftsMap(map);
}

export function clearConversationDraft(conversationId: string): void {
  'background only';
  const cleanId = conversationId.trim();
  if (!cleanId) {
    return;
  }
  const map = ensureDraftsLoaded();
  if (map[cleanId]) {
    delete map[cleanId];
    persistDraftsMap(map);
  }
}

function parsePickerState(raw: string | null): PersistedPickerState {
  if (!raw) {
    return { ...DEFAULT_PICKER_STATE };
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_PICKER_STATE };
    }
    const rec = parsed as Record<string, unknown>;
    const tab: 'emoji' | 'sticker' = rec.tab === 'sticker' ? 'sticker' : 'emoji';
    const validCategories = new Set<string>([
      'recent',
      'smileys',
      'gestures',
      'hearts',
      'animals',
      'food',
      'activities',
      'tech',
      'flags',
    ]);
    const emojiCategory =
      typeof rec.emojiCategory === 'string' && validCategories.has(rec.emojiCategory)
        ? (rec.emojiCategory as EmojiCategoryId)
        : DEFAULT_PICKER_STATE.emojiCategory;
    const stickerPackId =
      typeof rec.stickerPackId === 'string' && rec.stickerPackId.trim().length > 0
        ? rec.stickerPackId.trim()
        : DEFAULT_PICKER_STATE.stickerPackId;
    const emojiScrollTop =
      typeof rec.emojiScrollTop === 'number' &&
      Number.isFinite(rec.emojiScrollTop) &&
      rec.emojiScrollTop >= 0
        ? Math.round(rec.emojiScrollTop)
        : 0;
    const stickerScrollTop =
      typeof rec.stickerScrollTop === 'number' &&
      Number.isFinite(rec.stickerScrollTop) &&
      rec.stickerScrollTop >= 0
        ? Math.round(rec.stickerScrollTop)
        : 0;
    return {
      tab,
      emojiCategory,
      stickerPackId,
      emojiScrollTop,
      stickerScrollTop,
    };
  } catch {
    return { ...DEFAULT_PICKER_STATE };
  }
}

export function getPersistedPickerState(): PersistedPickerState {
  'background only';
  const raw = getNativeStorageItem(CHAT_PICKER_STATE_STORAGE_KEY);
  if (raw === null) {
    pickerStateCache = { ...DEFAULT_PICKER_STATE };
    return { ...pickerStateCache };
  }
  if (pickerStateCache === null) {
    pickerStateCache = parsePickerState(raw);
  }
  return { ...pickerStateCache };
}

export function savePersistedPickerState(
  patch: Partial<PersistedPickerState>,
): PersistedPickerState {
  'background only';
  const current = getPersistedPickerState();
  const next: PersistedPickerState = {
    ...current,
    ...patch,
    emojiScrollTop:
      patch.emojiScrollTop !== undefined
        ? Math.max(0, Math.round(patch.emojiScrollTop))
        : current.emojiScrollTop,
    stickerScrollTop:
      patch.stickerScrollTop !== undefined
        ? Math.max(0, Math.round(patch.stickerScrollTop))
        : current.stickerScrollTop,
  };
  pickerStateCache = next;
  setNativeStorageItem(CHAT_PICKER_STATE_STORAGE_KEY, JSON.stringify(next));
  return { ...next };
}

export async function hydrateChatDraftStore(): Promise<{
  drafts: Record<string, ChatConversationDraft>;
  pickerState: PersistedPickerState;
}> {
  'background only';
  const [rawDrafts, rawPicker] = await Promise.all([
    hydrateNativeStorageKey(CHAT_DRAFTS_STORAGE_KEY),
    hydrateNativeStorageKey(CHAT_PICKER_STATE_STORAGE_KEY),
  ]);
  const loadedDrafts = parseDraftsMap(rawDrafts);
  const currentDrafts = draftsCache ?? {};
  // In-memory edits made during current session take precedence over older persisted entries
  draftsCache = { ...loadedDrafts, ...currentDrafts };
  if (rawPicker) {
    pickerStateCache = parsePickerState(rawPicker);
  }
  return {
    drafts: { ...draftsCache },
    pickerState: getPersistedPickerState(),
  };
}

export function resetChatDraftStoreForTest(): void {
  draftsCache = null;
  pickerStateCache = null;
  resetNativeStorageForTest([CHAT_DRAFTS_STORAGE_KEY, CHAT_PICKER_STATE_STORAGE_KEY]);
}
