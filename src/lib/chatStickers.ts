import { getChatStickers } from '../api/client';
import type { IChatSticker, IChatStickerPack, LanguageCode } from '../types/models';

export const STICKER_CDN_ROOT = 'https://s3.codeandcafe.com/cnc-blog/stickers';

export const CAPYBARA_STICKER_BASE_URL = `${STICKER_CDN_ROOT}/capybara`;

export const STICKER_COOLDOWN_MS = 400;

export const OPTIMISTIC_STICKER_ID_PREFIX = 'opt-sticker-';
export const OPTIMISTIC_TEXT_ID_PREFIX = 'opt-text-';

export function isOptimisticStickerMessageId(id: string | null | undefined): boolean {
  return typeof id === 'string' && id.startsWith(OPTIMISTIC_STICKER_ID_PREFIX);
}

export function isOptimisticTextMessageId(id: string | null | undefined): boolean {
  return typeof id === 'string' && id.startsWith(OPTIMISTIC_TEXT_ID_PREFIX);
}

export function isOptimisticChatMessageId(id: string | null | undefined): boolean {
  return isOptimisticStickerMessageId(id) || isOptimisticTextMessageId(id);
}

function makeMobileSticker(
  packId: string,
  id: string,
  vi: string,
  en: string,
  ja: string,
  keywords: string[],
): IChatSticker {
  return {
    packId,
    id,
    url: `${STICKER_CDN_ROOT}/${packId}/${id}.webp`,
    label: { vi, en, ja },
    keywords,
    width: 512,
    height: 512,
  };
}

export const FALLBACK_CAPYBARA_STICKERS: readonly IChatSticker[] = [
  {
    packId: 'capybara',
    id: 'hi',
    url: `${CAPYBARA_STICKER_BASE_URL}/hi.webp`,
    label: { vi: 'Xin chào', en: 'Hi!', ja: 'やあ！' },
    keywords: ['hi', 'hello', 'chao', 'xin chao', 'wave'],
    width: 512,
    height: 512,
  },
  {
    packId: 'capybara',
    id: 'love',
    url: `${CAPYBARA_STICKER_BASE_URL}/love.webp`,
    label: { vi: 'Yêu thương', en: 'Love', ja: '大好き' },
    keywords: ['love', 'heart', 'yeu', 'tim', 'thuong'],
    width: 512,
    height: 512,
  },
  {
    packId: 'capybara',
    id: 'haha',
    url: `${CAPYBARA_STICKER_BASE_URL}/haha.webp`,
    label: { vi: 'Cười xỉu', en: 'Haha', ja: 'ははは' },
    keywords: ['haha', 'lol', 'cuoi', 'vui', 'laugh'],
    width: 512,
    height: 512,
  },
  {
    packId: 'capybara',
    id: 'coffee',
    url: `${CAPYBARA_STICKER_BASE_URL}/coffee.webp`,
    label: { vi: 'Cà phê code', en: 'Coffee & Code', ja: 'コーヒータイム' },
    keywords: ['coffee', 'cafe', 'code', 'work', 'ca phe'],
    width: 512,
    height: 512,
  },
  {
    packId: 'capybara',
    id: 'ok',
    url: `${CAPYBARA_STICKER_BASE_URL}/ok.webp`,
    label: { vi: 'Ok luôn', en: 'OK!', ja: 'オッケー' },
    keywords: ['ok', 'good', 'thumbs up', 'duoc', 'chuan'],
    width: 512,
    height: 512,
  },
  {
    packId: 'capybara',
    id: 'cry',
    url: `${CAPYBARA_STICKER_BASE_URL}/cry.webp`,
    label: { vi: 'Huhu', en: 'Cry', ja: 'えんえん' },
    keywords: ['cry', 'sad', 'huhu', 'khoc', 'buon'],
    width: 512,
    height: 512,
  },
  {
    packId: 'capybara',
    id: 'shocked',
    url: `${CAPYBARA_STICKER_BASE_URL}/shocked.webp`,
    label: { vi: 'Hả?!', en: 'Shocked', ja: 'ええっ！？' },
    keywords: ['shock', 'wow', 'ha', 'bat ngo', 'surprised'],
    width: 512,
    height: 512,
  },
  {
    packId: 'capybara',
    id: 'sleepy',
    url: `${CAPYBARA_STICKER_BASE_URL}/sleepy.webp`,
    label: { vi: 'Buồn ngủ', en: 'Sleepy', ja: 'ねむい' },
    keywords: ['sleep', 'zzz', 'ngu', 'buon ngu', 'tired'],
    width: 512,
    height: 512,
  },
  {
    packId: 'capybara',
    id: 'angry',
    url: `${CAPYBARA_STICKER_BASE_URL}/angry.webp`,
    label: { vi: 'Dỗi rồi', en: 'Pouty', ja: 'ぷんぷん' },
    keywords: ['angry', 'mad', 'doi', 'gian', 'grumpy'],
    width: 512,
    height: 512,
  },
  {
    packId: 'capybara',
    id: 'chill',
    url: `${CAPYBARA_STICKER_BASE_URL}/chill.webp`,
    label: { vi: 'Thư giãn', en: 'Chill', ja: 'まったり' },
    keywords: ['chill', 'relax', 'yuzu', 'thu gian', 'onsen'],
    width: 512,
    height: 512,
  },
  {
    packId: 'capybara',
    id: 'party',
    url: `${CAPYBARA_STICKER_BASE_URL}/party.webp`,
    label: { vi: 'Quẩy lên', en: 'Party!', ja: 'やったー！' },
    keywords: ['party', 'yay', 'celebrate', 'chuc mung', 'quay'],
    width: 512,
    height: 512,
  },
  {
    packId: 'capybara',
    id: 'shy',
    url: `${CAPYBARA_STICKER_BASE_URL}/shy.webp`,
    label: { vi: 'Ngại quá', en: 'Shy', ja: 'てれる' },
    keywords: ['shy', 'blush', 'ngai', 'xau ho', 'cute'],
    width: 512,
    height: 512,
  },
  makeMobileSticker('capybara', 'thumbs_down', 'Không ổn', 'Nope', 'ムリ', [
    'no',
    'nope',
    'khong',
    'khong on',
    'reject',
    'thumbs down',
  ]),
  makeMobileSticker('capybara', 'thinking', 'Để xem...', 'Hmm...', 'うーん', [
    'think',
    'hmm',
    'de xem',
    'suy nghi',
    'wonder',
  ]),
  makeMobileSticker('capybara', 'cool', 'Quá đỉnh', 'Cool', 'イケてる', [
    'cool',
    'sunglasses',
    'dinh',
    'ngau',
    'pro',
    'swag',
  ]),
  makeMobileSticker('capybara', 'hungry', 'Đói quá', 'Hungry', 'お腹すいた', [
    'hungry',
    'eat',
    'food',
    'doi',
    'an',
    'com',
  ]),
  makeMobileSticker('capybara', 'sorry', 'Xin lỗi nha', 'Sorry', 'ごめんね', [
    'sorry',
    'apologize',
    'xin loi',
    'forgive',
    'bow',
  ]),
  makeMobileSticker('capybara', 'working', 'Chạy deadline', 'Grinding', '残業中', [
    'work',
    'deadline',
    'code',
    'busy',
    'laptop',
    'panic',
  ]),
  makeMobileSticker('capybara', 'money', 'Lương về!', 'Payday!', '給料日！', [
    'money',
    'rich',
    'payday',
    'luong',
    'tien',
    'cash',
  ]),
  makeMobileSticker('capybara', 'mindblown', 'Ủa alo?!', 'Mind Blown', '頭パンク', [
    'mindblown',
    'wow',
    'ua alo',
    'soc',
    'explode',
    'brain',
  ]),
] as const;

export const FALLBACK_CAT_MEME_STICKERS: readonly IChatSticker[] = [
  makeMobileSticker('cat_meme', 'huh', 'Hả??', 'Huh?!', 'はぁ？', [
    'huh',
    'cat',
    'meo',
    'ha',
    'confused',
    'meme',
  ]),
  makeMobileSticker('cat_meme', 'crying_thumbs_up', 'Ổn mà...', "I'm Fine", '大丈夫...', [
    'cry',
    'fine',
    'on ma',
    'khoc',
    'thumbs up',
    'sad',
    'meo',
  ]),
  makeMobileSticker('cat_meme', 'smug', 'Chắc chưa?', 'Smug', 'ドヤ顔', [
    'smug',
    'chac chua',
    'salad',
    'cat',
    'meme',
    'smirk',
  ]),
  makeMobileSticker('cat_meme', 'side_eye', 'Nhìn gì?', 'Side Eye', 'ジト目', [
    'side eye',
    'sus',
    'nhin gi',
    'lieu',
    'judge',
    'meo',
  ]),
  makeMobileSticker('cat_meme', 'scream', 'Á á á!', 'AAAA!', 'ぎゃー！', [
    'scream',
    'panic',
    'het',
    'so',
    'aaa',
    'cat',
    'meme',
  ]),
  makeMobileSticker('cat_meme', 'pop_cat', 'Măm măm', 'Pop!', 'パクッ', [
    'pop',
    'popcat',
    'mam mam',
    'eat',
    'mouth',
    'meo',
  ]),
  makeMobileSticker('cat_meme', 'polite', 'Dạ vâng', 'Polite', 'かしこまり', [
    'polite',
    'da vang',
    'awkward',
    'smile',
    'beluga',
    'meo',
  ]),
  makeMobileSticker('cat_meme', 'ban_hammer', 'Gõ đầu!', 'Bonk!', 'ボンク！', [
    'bonk',
    'hammer',
    'go dau',
    'ban',
    'angry',
    'meo',
  ]),
  makeMobileSticker('cat_meme', 'vibing', 'Quẩy nhạc', 'Vibing', 'ノリノリ', [
    'vibe',
    'vibing',
    'music',
    'nhac',
    'chill',
    'headphone',
    'meo',
  ]),
  makeMobileSticker('cat_meme', 'loading', 'Đang load...', 'Loading...', '処理中...', [
    'loading',
    'lag',
    'blank',
    'brain',
    'dang load',
    'meo',
  ]),
  makeMobileSticker('cat_meme', 'rich', 'Đại gia', 'Rich Cat', 'お金持ち', [
    'rich',
    'cash',
    'dai gia',
    'tien',
    'boss',
    'cool',
    'meo',
  ]),
  makeMobileSticker('cat_meme', 'dead_inside', 'Hết cứu', 'Done', 'もう無理', [
    'dead',
    'tired',
    'het cuu',
    'met',
    'done',
    'ghost',
    'meo',
  ]),
] as const;

export const FALLBACK_HUSKY_STICKERS: readonly IChatSticker[] = [
  makeMobileSticker('husky', 'derp', 'Ngáo ngơ', 'Derp', 'アホ顔', [
    'derp',
    'husky',
    'ngao',
    'dog',
    'silly',
    'tongue',
  ]),
  makeMobileSticker('husky', 'awoo', 'Gâu ù ù!', 'Awoo!', 'アオーン！', [
    'awoo',
    'howl',
    'gau',
    'sing',
    'husky',
    'dog',
  ]),
  makeMobileSticker('husky', 'judge', 'Chê nha', 'Judging', 'ジト目', [
    'judge',
    'che',
    'deadpan',
    'bruh',
    'husky',
    'dog',
  ]),
  makeMobileSticker('husky', 'happy', 'Mừng quá!', 'Yay!', 'うれしい！', [
    'happy',
    'yay',
    'mung',
    'vui',
    'excited',
    'husky',
  ]),
  makeMobileSticker('husky', 'shock', 'Cái gì cơ?!', 'Whaaat?!', 'マジで！？', [
    'shock',
    'what',
    'cai gi co',
    'wow',
    'surprised',
    'husky',
  ]),
  makeMobileSticker('husky', 'dramatic', 'Ôi trời ơi!', 'Dramatic', 'オーマイガー', [
    'dramatic',
    'faint',
    'oi troi oi',
    'drama',
    'omg',
    'husky',
  ]),
  makeMobileSticker('husky', 'beg', 'Cho miếng đi', 'Please!', 'ちょうだい', [
    'beg',
    'please',
    'xin',
    'cho mieng di',
    'puppy eyes',
    'husky',
  ]),
  makeMobileSticker('husky', 'sleep', 'Khò khò', 'Zzz...', 'ぐーぐー', [
    'sleep',
    'zzz',
    'kho kho',
    'ngu',
    'nap',
    'husky',
  ]),
  makeMobileSticker('husky', 'rage', 'Cọc rồi nha', 'Spicy!', 'おこ！', [
    'rage',
    'angry',
    'coc',
    'gian',
    'mad',
    'husky',
  ]),
  makeMobileSticker('husky', 'love', 'Yêu lắm', 'Love u!', 'だいすき', [
    'love',
    'heart',
    'yeu',
    'tim',
    'hug',
    'husky',
  ]),
  makeMobileSticker('husky', 'zoomies', 'Chạy lẹ!', 'Zoomies!', '爆走！', [
    'zoomies',
    'run',
    'chay le',
    'fast',
    'speed',
    'husky',
  ]),
  makeMobileSticker('husky', 'ok_boss', 'Rõ thưa sếp', 'Roger!', '了解！', [
    'ok',
    'roger',
    'salute',
    'ro thua sep',
    'yes',
    'husky',
  ]),
] as const;

export const FALLBACK_CAPYBARA_PACK: IChatStickerPack = {
  id: 'capybara',
  name: 'Capybara Chill',
  iconUrl: `${CAPYBARA_STICKER_BASE_URL}/hi.webp`,
  stickers: [...FALLBACK_CAPYBARA_STICKERS],
};

export const FALLBACK_CAT_MEME_PACK: IChatStickerPack = {
  id: 'cat_meme',
  name: 'Mèo Meme',
  iconUrl: `${STICKER_CDN_ROOT}/cat_meme/huh.webp`,
  stickers: [...FALLBACK_CAT_MEME_STICKERS],
};

export const FALLBACK_HUSKY_PACK: IChatStickerPack = {
  id: 'husky',
  name: 'Husky Ngáo',
  iconUrl: `${STICKER_CDN_ROOT}/husky/derp.webp`,
  stickers: [...FALLBACK_HUSKY_STICKERS],
};

export const FALLBACK_STICKER_PACKS: readonly IChatStickerPack[] = [
  FALLBACK_CAPYBARA_PACK,
  FALLBACK_CAT_MEME_PACK,
  FALLBACK_HUSKY_PACK,
];

const RECENT_STICKERS_STORAGE_KEY = 'codeandcafe_mobile_recent_stickers';
const MAX_RECENT_STICKERS = 12;

let cachedPacks: IChatStickerPack[] | null = null;
let inFlightLoad: Promise<IChatStickerPack[]> | null = null;
let inMemoryRecentStickers: string[] | null = null;

export function makeStickerKey(packId: string, stickerId: string): string {
  return `${packId}:${stickerId}`;
}

export function getStickerLocalizedLabel(
  sticker: Pick<IChatSticker, 'id' | 'label'>,
  locale: LanguageCode,
): string {
  return (
    sticker.label?.[locale]?.trim() ||
    sticker.label?.vi?.trim() ||
    sticker.label?.en?.trim() ||
    sticker.id
  );
}

export function getCachedStickerPacks(): IChatStickerPack[] {
  return cachedPacks ? [...cachedPacks] : [...FALLBACK_STICKER_PACKS];
}

export async function loadChatStickerPacks(): Promise<IChatStickerPack[]> {
  if (cachedPacks && cachedPacks.length > 0) {
    return [...cachedPacks];
  }
  if (!inFlightLoad) {
    inFlightLoad = getChatStickers()
      .then((res) => {
        if (Array.isArray(res.packs) && res.packs.length > 0) {
          cachedPacks = res.packs;
          return [...res.packs];
        }
        return [...FALLBACK_STICKER_PACKS];
      })
      .catch(() => [...FALLBACK_STICKER_PACKS])
      .finally(() => {
        inFlightLoad = null;
      });
  }
  return inFlightLoad;
}

function readRecentStickersFromStorage(): string[] {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(RECENT_STICKERS_STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed
            .filter(
              (item): item is string =>
                typeof item === 'string' && item.includes(':') && item.trim().length >= 3,
            )
            .slice(0, MAX_RECENT_STICKERS);
        }
      }
    }
  } catch {
    // Ignore storage unavailability in Web Worker / Lynx runtime
  }
  return [];
}

function writeRecentStickersToStorage(keys: string[]): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(RECENT_STICKERS_STORAGE_KEY, JSON.stringify(keys));
    }
  } catch {
    // Ignore storage quota or Web Worker unavailability
  }
}

export function getRecentStickerKeys(): string[] {
  if (inMemoryRecentStickers === null) {
    inMemoryRecentStickers = readRecentStickersFromStorage();
  }
  return [...inMemoryRecentStickers];
}

export function recordRecentSticker(packId: string, stickerId: string): string[] {
  const cleanPack = packId.trim();
  const cleanId = stickerId.trim();
  if (!cleanPack || !cleanId) {
    return getRecentStickerKeys();
  }
  const key = makeStickerKey(cleanPack, cleanId);
  const current = getRecentStickerKeys();
  const next = [key, ...current.filter((item) => item !== key)].slice(0, MAX_RECENT_STICKERS);
  inMemoryRecentStickers = next;
  writeRecentStickersToStorage(next);
  return [...next];
}

export function resolveRecentStickers(
  packs: readonly IChatStickerPack[],
  keys: readonly string[],
): IChatSticker[] {
  const lookup = new Map<string, IChatSticker>();
  for (const pack of packs) {
    for (const sticker of pack.stickers) {
      lookup.set(makeStickerKey(sticker.packId, sticker.id), sticker);
    }
  }
  const resolved: IChatSticker[] = [];
  for (const key of keys) {
    const match = lookup.get(key);
    if (match) {
      resolved.push(match);
    }
  }
  return resolved;
}

const STICKER_PREFIX_REGEX = /^(?:Nhãn dán|Sticker|スタンプ)\s*:\s*(.+)$/i;

export function localizeStickerPreview(
  rawPreview: string,
  locale: LanguageCode,
  packs: readonly IChatStickerPack[],
  formatStickerPreview: (label: string) => string,
): string {
  const trimmed = rawPreview.trim();
  if (!trimmed) {
    return '';
  }
  const match = STICKER_PREFIX_REGEX.exec(trimmed);
  if (!match) {
    return rawPreview;
  }
  const rawLabel = match[1].trim();
  if (!rawLabel) {
    return rawPreview;
  }
  const normalizedTarget = rawLabel.toLowerCase();
  for (const pack of packs) {
    for (const sticker of pack.stickers) {
      if (
        sticker.id.toLowerCase() === normalizedTarget ||
        sticker.label.vi.toLowerCase() === normalizedTarget ||
        sticker.label.en.toLowerCase() === normalizedTarget ||
        sticker.label.ja.toLowerCase() === normalizedTarget
      ) {
        return formatStickerPreview(getStickerLocalizedLabel(sticker, locale));
      }
    }
  }
  return formatStickerPreview(rawLabel);
}

export function resetChatStickerStateForTest(): void {
  cachedPacks = null;
  inFlightLoad = null;
  inMemoryRecentStickers = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(RECENT_STICKERS_STORAGE_KEY);
    }
  } catch {
    // Ignore
  }
}
