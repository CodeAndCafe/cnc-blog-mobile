export type EmojiCategoryId =
  | 'recent'
  | 'smileys'
  | 'gestures'
  | 'hearts'
  | 'food'
  | 'tech';

export interface EmojiCategory {
  id: Exclude<EmojiCategoryId, 'recent'>;
  icon: string;
  labelKey: string;
  emojis: readonly string[];
}

export const QUICK_REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🔥'] as const;

export const EMOJI_CATEGORIES: readonly EmojiCategory[] = [
  {
    id: 'smileys',
    icon: '😀',
    labelKey: 'chat.emojiCategorySmileys',
    emojis: [
      '😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂',
      '🙂', '😉', '😊', '😇', '🥰', '😍', '🤩', '😘',
      '😋', '😜', '🤪', '😎', '🤓', '🧐', '🤔', '🫡',
      '😮', '😲', '😳', '🥺', '😢', '😭', '😤', '🤯',
    ],
  },
  {
    id: 'gestures',
    icon: '👍',
    labelKey: 'chat.emojiCategoryGestures',
    emojis: [
      '👍', '👎', '👏', '🙌', '🫶', '🤝', '🙏', '✌️',
      '🤞', '🤟', '🤘', '👌', '🤌', '👋', '🤚', '✋',
      '💪', '🫵', '👆', '👇', '👈', '👉', '✍️', '🎉',
    ],
  },
  {
    id: 'hearts',
    icon: '❤️',
    labelKey: 'chat.emojiCategoryHearts',
    emojis: [
      '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍',
      '🤎', '💖', '💗', '💓', '💞', '💕', '💘', '💝',
      '✨', '🌟', '⭐', '🔥', '💯', '✅', '⚡', '🎯',
    ],
  },
  {
    id: 'food',
    icon: '☕',
    labelKey: 'chat.emojiCategoryFood',
    emojis: [
      '☕', '🍵', '🧋', '🥐', '🥯', '🍰', '🧁', '🍩',
      '🍪', '🍫', '🍕', '🍔', '🍜', '🍣', '🍱', '🥟',
      '🌮', '🥗', '🍓', '🍑', '🍋', '🥑', '🍺', '🥂',
    ],
  },
  {
    id: 'tech',
    icon: '💻',
    labelKey: 'chat.emojiCategoryTech',
    emojis: [
      '💻', '🖥️', '⌨️', '🖱️', '📱', '⚙️', '🛠️', '🔧',
      '🧪', '🧬', '🚀', '🛰️', '📡', '🔋', '🔌', '💡',
      '📦', '📁', '📝', '📌', '🔗', '🔒', '🔑', '🐛',
    ],
  },
] as const;

const RECENT_EMOJIS_STORAGE_KEY = 'codeandcafe_mobile_recent_emojis';
const MAX_RECENT_EMOJIS = 24;

let inMemoryRecentEmojis: string[] | null = null;

function readRecentFromStorage(): string[] {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(RECENT_EMOJIS_STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .slice(0, MAX_RECENT_EMOJIS);
        }
      }
    }
  } catch {
    // Ignore storage unavailability in Web Worker / Lynx runtime
  }
  return [];
}

function writeRecentToStorage(emojis: string[]): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(RECENT_EMOJIS_STORAGE_KEY, JSON.stringify(emojis));
    }
  } catch {
    // Ignore storage quota or Web Worker unavailability
  }
}

export function getRecentEmojis(): string[] {
  if (inMemoryRecentEmojis === null) {
    inMemoryRecentEmojis = readRecentFromStorage();
  }
  return [...inMemoryRecentEmojis];
}

export function recordRecentEmoji(emoji: string): string[] {
  const clean = typeof emoji === 'string' ? emoji.trim() : '';
  if (!clean) {
    return getRecentEmojis();
  }
  const current = getRecentEmojis();
  const next = [clean, ...current.filter((item) => item !== clean)].slice(0, MAX_RECENT_EMOJIS);
  inMemoryRecentEmojis = next;
  writeRecentToStorage(next);
  return [...next];
}

export function resetRecentEmojisForTest(): void {
  inMemoryRecentEmojis = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(RECENT_EMOJIS_STORAGE_KEY);
    }
  } catch {
    // Ignore
  }
}
