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

const RAW_EMOJI_CATEGORIES: readonly (readonly [Exclude<EmojiCategoryId, 'recent'>, string, string, string])[] = [
  ['smileys', '😀', 'Smileys', '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 😉 😊 😇 🥰 😍 🤩 😘 😋 😜 🤪 😎 🤓 🧐 🤔 🫡 😮 😲 😳 🥺 😢 😭 😤 🤯'],
  ['gestures', '👍', 'Gestures', '👍 👎 👏 🙌 🫶 🤝 🙏 ✌️ 🤞 🤟 🤘 👌 🤌 👋 🤚 ✋ 💪 🫵 👆 👇 👈 👉 ✍️ 🎉'],
  ['hearts', '❤️', 'Hearts', '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💖 💗 💓 💞 💕 💘 💝 ✨ 🌟 ⭐ 🔥 💯 ✅ ⚡ 🎯'],
  ['food', '☕', 'Food', '☕ 🍵 🧋 🥐 🥯 🍰 🧁 🍩 🍪 🍫 🍕 🍔 🍜 🍣 🍱 🥟 🌮 🥗 🍓 🍑 🍋 🥑 🍺 🥂'],
  ['tech', '💻', 'Tech', '💻 🖥️ ⌨️ 🖱️ 📱 ⚙️ 🛠️ 🔧 🧪 🧬 🚀 🛰️ 📡 🔋 🔌 💡 📦 📁 📝 📌 🔗 🔒 🔑 🐛'],
];

export const EMOJI_CATEGORIES: readonly EmojiCategory[] = RAW_EMOJI_CATEGORIES.map(
  ([id, icon, suffix, list]) => ({
    id,
    icon,
    labelKey: `chat.emojiCategory${suffix}`,
    emojis: list.split(' '),
  }),
);

const RECENT_EMOJIS_STORAGE_KEY = 'codeandcafe_mobile_recent_emojis';
const MAX_RECENT_EMOJIS = 24;

let inMemoryRecentEmojis: string[] | null = null;

function readRecentFromStorage(): string[] {
  'background only';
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
  'background only';
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(RECENT_EMOJIS_STORAGE_KEY, JSON.stringify(emojis));
    }
  } catch {
    // Ignore storage quota or Web Worker unavailability
  }
}

export function getRecentEmojis(): string[] {
  'background only';
  if (inMemoryRecentEmojis === null) {
    inMemoryRecentEmojis = readRecentFromStorage();
  }
  return [...inMemoryRecentEmojis];
}

export function recordRecentEmoji(emoji: string): string[] {
  'background only';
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
