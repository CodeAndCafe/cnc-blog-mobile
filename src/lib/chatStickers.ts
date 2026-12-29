import { getChatStickers } from '../api/client';
import type { IChatSticker, IChatStickerPack, LanguageCode } from '../types/models';
import {
  getNativeStorageItem,
  hydrateNativeStorageKey,
  removeNativeStorageItem,
  resetNativeStorageForTest,
  setNativeStorageItem,
} from './nativeStorage';
import {
  buildNormalizedHaystack,
  matchesNormalizedSearch,
  tokenizeSearchQuery,
} from './searchNormalize';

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

type StickerRow = readonly [string, string, string, string, string];

function unpackStickers(packId: string, rows: readonly StickerRow[]): IChatSticker[] {
  if (typeof __MAIN_THREAD__ !== 'undefined' && __MAIN_THREAD__) {
    return [];
  }
  const base = `${STICKER_CDN_ROOT}/${packId}/`;
  return rows.map(([id, vi, en, ja, kw]) => ({
    packId,
    id,
    url: `${base}${id}.webp`,
    label: { vi, en, ja },
    keywords: kw ? kw.split('|') : [],
    width: 512,
    height: 512,
  }));
}

export const FALLBACK_CAPYBARA_STICKERS: readonly IChatSticker[] = unpackStickers("capybara", [
  ["hi", "Xin chào", "Hi!", "やあ！", "hi|hello|chao|xin chao|wave"],
  ["love", "Yêu thương", "Love", "大好き", "love|heart|yeu|tim|thuong"],
  ["haha", "Cười xỉu", "Haha", "ははは", "haha|lol|cuoi|vui|laugh"],
  ["coffee", "Cà phê code", "Coffee & Code", "コーヒータイム", "coffee|cafe|code|work|ca phe"],
  ["ok", "Ok luôn", "OK!", "オッケー", "ok|good|thumbs up|duoc|chuan"],
  ["cry", "Huhu", "Cry", "えんえん", "cry|sad|huhu|khoc|buon"],
  ["shocked", "Hả?!", "Shocked", "ええっ！？", "shock|wow|ha|bat ngo|surprised"],
  ["sleepy", "Buồn ngủ", "Sleepy", "ねむい", "sleep|zzz|ngu|buon ngu|tired"],
  ["angry", "Dỗi rồi", "Pouty", "ぷんぷん", "angry|mad|doi|gian|grumpy"],
  ["chill", "Thư giãn", "Chill", "まったり", "chill|relax|yuzu|thu gian|onsen"],
  ["party", "Quẩy lên", "Party!", "やったー！", "party|yay|celebrate|chuc mung|quay"],
  ["shy", "Ngại quá", "Shy", "てれる", "shy|blush|ngai|xau ho|cute"],
  ["thumbs_down", "Không ổn", "Nope", "ムリ", "no|nope|khong|khong on|reject|thumbs down"],
  ["thinking", "Để xem...", "Hmm...", "うーん", "think|hmm|de xem|suy nghi|wonder"],
  ["cool", "Quá đỉnh", "Cool", "イケてる", "cool|sunglasses|dinh|ngau|pro|swag"],
  ["hungry", "Đói quá", "Hungry", "お腹すいた", "hungry|eat|food|doi|an|com"],
  ["sorry", "Xin lỗi nha", "Sorry", "ごめんね", "sorry|apologize|xin loi|forgive|bow"],
  ["working", "Chạy deadline", "Grinding", "残業中", "work|deadline|code|busy|laptop|panic"],
  ["money", "Lương về!", "Payday!", "給料日！", "money|rich|payday|luong|tien|cash"],
  ["mindblown", "Ủa alo?!", "Mind Blown", "頭パンク", "mindblown|wow|ua alo|soc|explode|brain"],
]);

export const FALLBACK_CAPYBARA_PACK: IChatStickerPack = {
  id: "capybara",
  name: "Capybara Chill",
  iconUrl: `${STICKER_CDN_ROOT}/capybara/hi.webp`,
  stickers: [...FALLBACK_CAPYBARA_STICKERS],
};

export const FALLBACK_CAT_MEME_STICKERS: readonly IChatSticker[] = unpackStickers("cat_meme", [
  ["huh", "Hả??", "Huh?!", "はぁ？", "huh|cat|meo|ha|confused|meme"],
  ["crying_thumbs_up", "Ổn mà...", "I'm Fine", "大丈夫...", "cry|fine|on ma|khoc|thumbs up|sad|meo"],
  ["smug", "Chắc chưa?", "Smug", "ドヤ顔", "smug|chac chua|salad|cat|meme|smirk"],
  ["side_eye", "Nhìn gì?", "Side Eye", "ジト目", "side eye|sus|nhin gi|lieu|judge|meo"],
  ["scream", "Á á á!", "AAAA!", "ぎゃー！", "scream|panic|het|so|aaa|cat|meme"],
  ["pop_cat", "Măm măm", "Pop!", "パクッ", "pop|popcat|mam mam|eat|mouth|meo"],
  ["polite", "Dạ vâng", "Polite", "かしこまり", "polite|da vang|awkward|smile|beluga|meo"],
  ["ban_hammer", "Gõ đầu!", "Bonk!", "ボンク！", "bonk|hammer|go dau|ban|angry|meo"],
  ["vibing", "Quẩy nhạc", "Vibing", "ノリノリ", "vibe|vibing|music|nhac|chill|headphone|meo"],
  ["loading", "Đang load...", "Loading...", "処理中...", "loading|lag|blank|brain|dang load|meo"],
  ["rich", "Đại gia", "Rich Cat", "お金持ち", "rich|cash|dai gia|tien|boss|cool|meo"],
  ["dead_inside", "Hết cứu", "Done", "もう無理", "dead|tired|het cuu|met|done|ghost|meo"],
]);

export const FALLBACK_CAT_MEME_PACK: IChatStickerPack = {
  id: "cat_meme",
  name: "Mèo Meme",
  iconUrl: `${STICKER_CDN_ROOT}/cat_meme/huh.webp`,
  stickers: [...FALLBACK_CAT_MEME_STICKERS],
};

export const FALLBACK_HUSKY_STICKERS: readonly IChatSticker[] = unpackStickers("husky", [
  ["derp", "Ngáo ngơ", "Derp", "アホ顔", "derp|husky|ngao|dog|silly|tongue"],
  ["awoo", "Gâu ù ù!", "Awoo!", "アオーン！", "awoo|howl|gau|sing|husky|dog"],
  ["judge", "Chê nha", "Judging", "ジト目", "judge|che|deadpan|bruh|husky|dog"],
  ["happy", "Mừng quá!", "Yay!", "うれしい！", "happy|yay|mung|vui|excited|husky"],
  ["shock", "Cái gì cơ?!", "Whaaat?!", "マジで！？", "shock|what|cai gi co|wow|surprised|husky"],
  ["dramatic", "Ôi trời ơi!", "Dramatic", "オーマイガー", "dramatic|faint|oi troi oi|drama|omg|husky"],
  ["beg", "Cho miếng đi", "Please!", "ちょうだい", "beg|please|xin|cho mieng di|puppy eyes|husky"],
  ["sleep", "Khò khò", "Zzz...", "ぐーぐー", "sleep|zzz|kho kho|ngu|nap|husky"],
  ["rage", "Cọc rồi nha", "Spicy!", "おこ！", "rage|angry|coc|gian|mad|husky"],
  ["love", "Yêu lắm", "Love u!", "だいすき", "love|heart|yeu|tim|hug|husky"],
  ["zoomies", "Chạy lẹ!", "Zoomies!", "爆走！", "zoomies|run|chay le|fast|speed|husky"],
  ["ok_boss", "Rõ thưa sếp", "Roger!", "了解！", "ok|roger|salute|ro thua sep|yes|husky"],
]);

export const FALLBACK_HUSKY_PACK: IChatStickerPack = {
  id: "husky",
  name: "Husky Ngáo",
  iconUrl: `${STICKER_CDN_ROOT}/husky/derp.webp`,
  stickers: [...FALLBACK_HUSKY_STICKERS],
};

export const FALLBACK_FAT_TIGER_STICKERS: readonly IChatSticker[] = unpackStickers("fat_tiger", [
  ["hi", "Xin chào", "Hi!", "やあ！", "hi|hello|chao|xin chao|wave|ho beo|tiger"],
  ["smug", "Khinh bỉ", "Smug", "ドヤ顔", "smug|khinh bi|nhin deu|meme|ho beo|tiger"],
  ["haha", "Cười lăn", "LMAO", "爆笑", "haha|lmao|lol|cuoi|cuoi lan|laugh|ho beo"],
  ["love", "Yêu quá", "Love", "大好き", "love|heart|yeu|tim|yeu qua|ho beo"],
  ["shock", "Hả gì cơ?!", "WTF?!", "マジか！？", "shock|wtf|ha|soc|bat ngo|ho beo"],
  ["cry", "Khóc thét", "Sobbing", "号泣", "cry|sob|huhu|khoc|buon|ho beo"],
  ["angry", "Quạu nha", "Furious", "激おこ", "angry|mad|quau|gian|doi|ho beo"],
  ["ok", "Ok sếp", "OK Boss", "了解！", "ok|boss|duoc|chuan|thumbs up|ho beo"],
  ["eat", "Ăn thôi", "Nom Nom", "もぐもぐ", "eat|food|nom|an|doi|com|ho beo"],
  ["sleep", "Ngủ nướng", "Sleepy", "爆睡", "sleep|zzz|ngu|buon ngu|tired|ho beo"],
  ["coffee", "Cà phê gấp", "Need Coffee", "コーヒー必須", "coffee|cafe|ca phe|tinh tao|work|ho beo"],
  ["work", "Gõ code", "Grinding", "作業中", "work|code|deadline|laptop|lam viec|ho beo"],
  ["rich", "Đại gia", "Rich", "お金持ち", "rich|money|dai gia|tien|luong|ho beo"],
  ["broke", "Hết tiền", "Broke", "金欠", "broke|poor|het tien|vi rong|chay tui|ho beo"],
  ["side_eye", "Ủa sao kì", "Side Eye", "ジト目", "side eye|sus|ua|ky la|nghi ngo|ho beo"],
  ["thumbs_up_cry", "Ổn lắm luôn", "It's Fine", "大丈夫...", "fine|cry|on|khoc|thumbs up|meme|ho beo"],
  ["shy", "Ngại ghê", "Shy", "照れる", "shy|blush|ngai|xau ho|cute|ho beo"],
  ["sorry", "Xin lỗi ạ", "So Sorry", "ごめんなさい", "sorry|apologize|xin loi|nan ni|ho beo"],
  ["flex", "Quá mạnh", "Flex", "ムキムキ", "flex|strong|manh|ngau|cool|ho beo"],
  ["lazy", "Lười quá", "Too Lazy", "だるい", "lazy|chill|luoi|nam|met|ho beo"],
  ["party", "Quẩy lên", "Party!", "パーティー！", "party|yay|quay|chuc mung|celebrate|ho beo"],
  ["thinking", "Để tính", "Thinking", "考え中", "think|hmm|de tinh|suy nghi|wonder|ho beo"],
  ["run", "Chạy lẹ", "Run Away", "逃げる！", "run|escape|chay|tron|panic|ho beo"],
  ["chef_kiss", "Hết nước chấm", "Chef's Kiss", "最高！", "chef kiss|perfect|tuyet voi|dinh|het nuoc cham|ho beo"],
]);

export const FALLBACK_FAT_TIGER_PACK: IChatStickerPack = {
  id: "fat_tiger",
  name: "Hổ Béo Meme",
  iconUrl: `${STICKER_CDN_ROOT}/fat_tiger/smug.webp`,
  stickers: [...FALLBACK_FAT_TIGER_STICKERS],
};

export const FALLBACK_FAT_DRAGON_STICKERS: readonly IChatSticker[] = unpackStickers("fat_dragon", [
  ["hi", "Xin chào", "Hi!", "やあ！", "hi|hello|chao|xin chao|wave|rong beo|dragon"],
  ["fire", "Khè lửa", "Fire Breath", "ファイア！", "fire|flame|khe lua|chay|nong|rong beo|dragon"],
  ["haha", "Cười xỉu", "LMAO", "爆笑", "haha|lmao|lol|cuoi|cuoi xiu|laugh|rong beo"],
  ["love", "Thả tim", "Love", "大好き", "love|heart|tim|tha tim|yeu|rong beo"],
  ["shock", "Sốc ngang", "Shocked", "ショック！", "shock|wow|soc|ha|bat ngo|rong beo"],
  ["cry", "Mếu máo", "Crying", "号泣", "cry|sad|huhu|meu|khoc|rong beo"],
  ["angry", "Cáu nha", "Angry", "激おこ", "angry|mad|cau|gian|quau|rong beo"],
  ["ok", "Chốt đơn", "OK!", "オッケー！", "ok|good|chot don|duoc|thumbs up|rong beo"],
  ["eat", "Măm măm", "Yummy", "もぐもぐ", "eat|food|mam mam|an|doi|drumstick|rong beo"],
  ["sleep", "Khò khò", "Sleepy", "ぐっすり", "sleep|zzz|kho kho|ngu|buon ngu|rong beo"],
  ["tea", "Trà sữa nè", "Boba Time", "タピオカ", "tea|boba|tra sua|uong|chill|rong beo"],
  ["work", "Cày việc", "Working", "仕事中", "work|code|deadline|cay viec|laptop|rong beo"],
  ["smug", "Đắc ý", "Smug", "ドヤ顔", "smug|dac y|nhin deu|meme|cool|rong beo"],
  ["side_eye", "Liếc nhẹ", "Side Eye", "ジト目", "side eye|sus|liec|nghi ngo|ua|rong beo"],
  ["beg", "Năn nỉ đó", "Please", "お願い！", "beg|please|nan ni|xin|puppy eyes|rong beo"],
  ["dead", "Hết pin", "Drained", "電池切れ", "dead|tired|het pin|xiu|met|exhausted|rong beo"],
  ["dance", "Lắc hông", "Vibing", "ノリノリ", "dance|vibe|lac hong|quay|vui|music|rong beo"],
  ["shy", "Mắc cỡ", "Shy", "照れる", "shy|blush|mac co|ngai|cute|rong beo"],
  ["rich", "Lên hương", "Rich", "大富豪", "rich|money|gold|len huong|giau|tien|rong beo"],
  ["broke", "Cháy túi", "Broke", "金欠", "broke|poor|chay tui|het tien|vi rong|rong beo"],
  ["clap", "Đỉnh nóc", "Bravo!", "拍手！", "clap|bravo|dinh noc|khen|vo tay|rong beo"],
  ["thinking", "Ủa khoan", "Hmm...", "うーん", "think|hmm|ua khoan|suy nghi|wonder|rong beo"],
  ["bonk", "Gõ đầu", "Bonk!", "ポカッ！", "bonk|go dau|danh|meme|bat|rong beo"],
  ["heart_eyes", "Mê chữ ê", "Obsessed", "メロメロ", "heart eyes|me|cute|thich|love|rong beo"],
]);

export const FALLBACK_FAT_DRAGON_PACK: IChatStickerPack = {
  id: "fat_dragon",
  name: "Rồng Béo Meme",
  iconUrl: `${STICKER_CDN_ROOT}/fat_dragon/fire.webp`,
  stickers: [...FALLBACK_FAT_DRAGON_STICKERS],
};

export const FALLBACK_STICKER_PACKS: readonly IChatStickerPack[] = [
  FALLBACK_CAPYBARA_PACK,
  FALLBACK_CAT_MEME_PACK,
  FALLBACK_HUSKY_PACK,
  FALLBACK_FAT_TIGER_PACK,
  FALLBACK_FAT_DRAGON_PACK,
];

export const RECENT_STICKERS_STORAGE_KEY = 'chat_recent_stickers';
const LEGACY_RECENT_STICKERS_STORAGE_KEY = 'codeandcafe_mobile_recent_stickers';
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
  'background only';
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

export function searchStickers(
  packs: readonly IChatStickerPack[],
  query: string,
): IChatSticker[] {
  const tokens = tokenizeSearchQuery(query);
  if (tokens.length === 0) {
    return packs.flatMap((pack) => pack.stickers);
  }
  const matches: IChatSticker[] = [];
  for (let p = 0; p < packs.length; p += 1) {
    const pack = packs[p];
    for (let s = 0; s < pack.stickers.length; s += 1) {
      const sticker = pack.stickers[s];
      const haystack = buildNormalizedHaystack([
        pack.id,
        pack.name,
        sticker.id,
        sticker.label?.vi,
        sticker.label?.en,
        sticker.label?.ja,
        ...(sticker.keywords ?? []),
      ]);
      if (matchesNormalizedSearch(haystack, tokens)) {
        matches.push(sticker);
      }
    }
  }
  return matches;
}

function parseRecentStickersJson(raw: string | null): string[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .filter(
          (item): item is string =>
            typeof item === 'string' && item.includes(':') && item.trim().length >= 3,
        )
        .slice(0, MAX_RECENT_STICKERS);
    }
  } catch {
    // Ignore invalid JSON
  }
  return [];
}

function readRecentStickersFromStorage(): string[] {
  'background only';
  const raw = getNativeStorageItem(
    RECENT_STICKERS_STORAGE_KEY,
    LEGACY_RECENT_STICKERS_STORAGE_KEY,
  );
  return parseRecentStickersJson(raw);
}

function writeRecentStickersToStorage(keys: string[]): void {
  'background only';
  setNativeStorageItem(
    RECENT_STICKERS_STORAGE_KEY,
    JSON.stringify(keys),
    LEGACY_RECENT_STICKERS_STORAGE_KEY,
  );
}

export function getRecentStickerKeys(): string[] {
  if (inMemoryRecentStickers === null) {
    inMemoryRecentStickers = readRecentStickersFromStorage();
  }
  return [...inMemoryRecentStickers];
}

export async function hydrateRecentStickers(): Promise<string[]> {
  'background only';
  const raw = await hydrateNativeStorageKey(
    RECENT_STICKERS_STORAGE_KEY,
    LEGACY_RECENT_STICKERS_STORAGE_KEY,
  );
  const parsed = parseRecentStickersJson(raw);
  if (parsed.length > 0) {
    const merged = Array.from(new Set([...(inMemoryRecentStickers ?? []), ...parsed])).slice(
      0,
      MAX_RECENT_STICKERS,
    );
    inMemoryRecentStickers = merged;
  } else if (inMemoryRecentStickers === null) {
    inMemoryRecentStickers = [];
  }
  return [...inMemoryRecentStickers];
}

export function recordRecentSticker(packId: string, stickerId: string): string[] {
  'background only';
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

export function clearRecentStickers(): string[] {
  'background only';
  inMemoryRecentStickers = [];
  removeNativeStorageItem(RECENT_STICKERS_STORAGE_KEY, LEGACY_RECENT_STICKERS_STORAGE_KEY);
  return [];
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
  resetNativeStorageForTest([RECENT_STICKERS_STORAGE_KEY, LEGACY_RECENT_STICKERS_STORAGE_KEY]);
}
