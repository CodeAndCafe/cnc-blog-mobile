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

export type EmojiCategoryId =
  | 'recent'
  | 'smileys'
  | 'gestures'
  | 'hearts'
  | 'animals'
  | 'food'
  | 'activities'
  | 'tech'
  | 'flags';

export type NonRecentEmojiCategoryId = Exclude<EmojiCategoryId, 'recent'>;

export interface EmojiItem {
  emoji: string;
  name: string;
  keywords: readonly string[];
  category: NonRecentEmojiCategoryId;
}

export interface EmojiCategory {
  id: NonRecentEmojiCategoryId;
  icon: string;
  labelKey: string;
  emojis: readonly string[];
}

export const QUICK_REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🔥'] as const;

type CompactEmojiEntry = readonly [string, string, string];

const CATEGORY_META: readonly {
  id: NonRecentEmojiCategoryId;
  icon: string;
  labelKey: string;
  entries: readonly CompactEmojiEntry[];
}[] = [
  {
    id: 'smileys',
    icon: '😀',
    labelKey: 'chat.emojiCategorySmileys',
    entries: [
      ['😀', 'grinning face', 'smile happy vui cuoi 笑顔'],
      ['😃', 'grinning big eyes', 'smile happy vui cuoi'],
      ['😄', 'grinning smiling eyes', 'laugh smile cuoi vui'],
      ['😁', 'beaming face', 'grin happy cuoi nhe rang'],
      ['😆', 'grinning squinting', 'haha laugh cuoi hihi'],
      ['😅', 'grinning sweat', 'phew relief ngai do mo hoi'],
      ['🤣', 'rofl', 'rofl lol haha cuoi lan cuoi xiu 爆笑'],
      ['😂', 'tears of joy', 'lol haha laugh cuoi ra nuoc mat 泣き笑い'],
      ['🙂', 'slightly smiling', 'smile ok nhe nhang'],
      ['🙃', 'upside down', 'silly ironic nguoc'],
      ['😉', 'winking face', 'wink nhay mat'],
      ['😊', 'smiling eyes', 'blush warm vui mim cuoi 嬉しい'],
      ['😇', 'smiling halo', 'angel innocent thien than'],
      ['🥰', 'smiling hearts', 'love adore yeu thuong thuong 大好き'],
      ['😍', 'heart eyes', 'love crush me man tim'],
      ['🤩', 'star struck', 'wow amazing tuyet voi lung linh'],
      ['😘', 'blowing kiss', 'kiss love hon'],
      ['😋', 'savoring food', 'yum delicious ngon them'],
      ['😜', 'winking tongue', 'playful joke treu le luoi'],
      ['🤪', 'zany face', 'crazy funny ngao ngo'],
      ['😎', 'sunglasses', 'cool ngau dinh pro'],
      ['🤓', 'nerd face', 'geek dev study hoc hanh'],
      ['🧐', 'monocle', 'inspect review soi xet'],
      ['🤔', 'thinking', 'think hmm suy nghi de xem うーん'],
      ['🫡', 'saluting', 'salute respect roger ro thua sep'],
      ['🤨', 'raised eyebrow', 'skeptical huh nghi ngo'],
      ['😐', 'neutral', 'meh blank binh thuong'],
      ['😑', 'expressionless', 'blank bruh can loi'],
      ['😏', 'smirking', 'smirk sly nhin deu dac y'],
      ['🙄', 'rolling eyes', 'eyeroll whatever bo tay'],
      ['😬', 'grimacing', 'awkward oops ngai qua'],
      ['😌', 'relieved', 'calm peace nhe nhom thu gian'],
      ['😴', 'sleeping', 'sleep zzz ngu buon ngu 眠い'],
      ['🥳', 'partying', 'party celebrate chuc mung quay'],
      ['😮', 'open mouth', 'wow surprise ngac nhien ha'],
      ['😲', 'astonished', 'shock amazed soc bat ngo'],
      ['😳', 'flushed', 'shy embarrassed ngai do mat'],
      ['🥺', 'pleading', 'please puppy nan ni xin'],
      ['😢', 'crying', 'sad tear buon khoc huhu 悲しい'],
      ['😭', 'loudly crying', 'sob cry khoc thet huhu 号泣'],
      ['😤', 'steam nose', 'triumph hmph gian doi cau'],
      ['😡', 'pouting angry', 'angry mad gian quau tuc 怒る'],
      ['🤯', 'exploding head', 'mindblown shocked soc no nao'],
      ['😱', 'screaming fear', 'omg scared so hoang'],
      ['🤗', 'hugging', 'hug warm om ap'],
      ['🤭', 'hand over mouth', 'oops giggle che mieng'],
      ['🤫', 'shushing', 'quiet secret suyt im lang'],
      ['🫠', 'melting', 'melt tired met xiu het pin'],
    ],
  },
  {
    id: 'gestures',
    icon: '👍',
    labelKey: 'chat.emojiCategoryGestures',
    entries: [
      ['👍', 'thumbs up', 'like yes ok good dong y duoc いいね'],
      ['👎', 'thumbs down', 'dislike no bad khong on che'],
      ['👏', 'clapping hands', 'clap bravo vo tay chuc mung 拍手'],
      ['🙌', 'raising hands', 'hooray celebrate tuyet voi mung'],
      ['🫶', 'heart hands', 'love heart tha tim yeu'],
      ['🤝', 'handshake', 'deal agree bat tay hop tac'],
      ['🙏', 'folded hands', 'thanks please cam on xin loi ありがとう'],
      ['✌️', 'victory hand', 'peace win hi chien thang'],
      ['🤞', 'crossed fingers', 'luck hope may man hy vong'],
      ['🤟', 'love you gesture', 'love rock yeu'],
      ['🤘', 'horns', 'rock metal quay'],
      ['👌', 'ok hand', 'ok perfect chuan duoc'],
      ['🤌', 'pinched fingers', 'chef kiss dinh tuyet'],
      ['👋', 'waving hand', 'hello hi bye chao xin chao こんにちは'],
      ['🤚', 'raised back hand', 'stop cho chut'],
      ['✋', 'raised hand', 'stop high five gio tay'],
      ['🤙', 'call me', 'call chill shaka goi dien'],
      ['💪', 'flexed biceps', 'strong muscle co len manh me 頑張れ'],
      ['🫵', 'pointing viewer', 'you chi ban'],
      ['👆', 'pointing up', 'up tren y tuong'],
      ['👇', 'pointing down', 'down duoi'],
      ['👈', 'pointing left', 'left trai'],
      ['👉', 'pointing right', 'right phai'],
      ['✍️', 'writing hand', 'write note viet bai'],
      ['👀', 'eyes', 'look watch see xem nhin'],
      ['🧠', 'brain', 'smart idea think nao suy nghi'],
      ['👍🏽', 'thumbs up medium', 'like ok good dong y'],
      ['👩‍💻', 'technologist', 'dev coder lap trinh vien code'],
    ],
  },
  {
    id: 'hearts',
    icon: '❤️',
    labelKey: 'chat.emojiCategoryHearts',
    entries: [
      ['❤️', 'red heart', 'love heart tim yeu thuong ハート'],
      ['🧡', 'orange heart', 'heart warm cafe tim cam'],
      ['💛', 'yellow heart', 'heart friend tim vang'],
      ['💚', 'green heart', 'heart green tim xanh la'],
      ['💙', 'blue heart', 'heart blue tim xanh duong'],
      ['💜', 'purple heart', 'heart purple tim tim'],
      ['🖤', 'black heart', 'heart dark tim den'],
      ['🤍', 'white heart', 'heart pure tim trang'],
      ['🤎', 'brown heart', 'heart coffee tim nau'],
      ['💔', 'broken heart', 'sad heartbreak tan vo'],
      ['💖', 'sparkling heart', 'love sparkle tim lap lanh'],
      ['💗', 'growing heart', 'love heart tim dap'],
      ['💓', 'beating heart', 'love heartbeat tim'],
      ['💞', 'revolving hearts', 'love hearts tim'],
      ['💕', 'two hearts', 'love hearts hai tim'],
      ['💘', 'heart arrow', 'cupid crush trung tinh'],
      ['💝', 'heart ribbon', 'gift love qua tang'],
      ['✨', 'sparkles', 'magic clean shine lung linh キラキラ'],
      ['🌟', 'glowing star', 'shine super sao sang'],
      ['⭐', 'star', 'favorite star ngoi sao'],
      ['🔥', 'fire', 'hot lit awesome chay dinh 燃える'],
      ['💯', 'hundred points', '100 perfect chuan diem muoi'],
      ['✅', 'check mark', 'done yes ok xong da xong'],
      ['❌', 'cross mark', 'no wrong cancel sai huy'],
      ['⚡', 'high voltage', 'fast lightning nhanh set'],
      ['🎯', 'bullseye', 'target goal chuan muc tieu'],
    ],
  },
  {
    id: 'animals',
    icon: '🐱',
    labelKey: 'chat.emojiCategoryAnimals',
    entries: [
      ['🐶', 'dog face', 'dog puppy cho cun husky 犬'],
      ['🐱', 'cat face', 'cat kitty meo meme 猫'],
      ['🐭', 'mouse face', 'mouse chuot'],
      ['🐹', 'hamster', 'hamster chuot tui'],
      ['🐰', 'rabbit', 'bunny tho'],
      ['🦊', 'fox', 'fox cao'],
      ['🐻', 'bear', 'bear gau'],
      ['🐼', 'panda', 'panda gau truc'],
      ['🐨', 'koala', 'koala gau tui'],
      ['🐯', 'tiger', 'tiger ho beo cop 虎'],
      ['🦁', 'lion', 'lion su tu'],
      ['🐸', 'frog', 'frog ech pepe'],
      ['🐵', 'monkey', 'monkey khi'],
      ['🐥', 'chick', 'bird chick ga con'],
      ['🐧', 'penguin', 'penguin chim canh cut'],
      ['🦆', 'duck', 'duck vit'],
      ['🐉', 'dragon', 'dragon rong beo 龍'],
      ['🦄', 'unicorn', 'unicorn ky lan'],
      ['🐝', 'bee', 'bee ong cham chi'],
      ['🦋', 'butterfly', 'butterfly buom'],
      ['🌸', 'cherry blossom', 'sakura flower hoa anh dao 桜'],
      ['🌻', 'sunflower', 'flower hoa huong duong'],
      ['🌿', 'herb', 'plant leaf la cay xanh'],
      ['🌈', 'rainbow', 'rainbow cau vong'],
      ['☀️', 'sun', 'sunny nang mat troi'],
      ['❄️', 'snowflake', 'winter snow tuyet mua dong 雪'],
    ],
  },
  {
    id: 'food',
    icon: '☕',
    labelKey: 'chat.emojiCategoryFood',
    entries: [
      ['☕', 'coffee', 'coffee cafe ca phe tea コーヒー'],
      ['🍵', 'matcha tea', 'matcha tea tra xanh お茶'],
      ['🧋', 'bubble tea', 'boba tra sua drink タピオカ'],
      ['🥤', 'iced drink', 'drink soda nuoc ngot'],
      ['🥐', 'croissant', 'bakery breakfast banh sung bo'],
      ['🥯', 'bagel', 'bread banh mi'],
      ['🍰', 'shortcake', 'cake dessert banh ngot'],
      ['🎂', 'birthday cake', 'birthday sinh nhat banh kem'],
      ['🧁', 'cupcake', 'sweet cake banh'],
      ['🍩', 'doughnut', 'donut sweet banh vong'],
      ['🍪', 'cookie', 'snack sweet banh quy'],
      ['🍫', 'chocolate', 'sweet socola'],
      ['🍕', 'pizza', 'food lunch pizza'],
      ['🍔', 'burger', 'hamburger food'],
      ['🍜', 'noodle bowl', 'pho ramen noodle mi bun ラーメン'],
      ['🍣', 'sushi', 'japanese food sushi 寿司'],
      ['🍱', 'bento box', 'lunch food com hop 弁当'],
      ['🥟', 'dumpling', 'dimsum banh bao ha cao'],
      ['🌮', 'taco', 'food taco'],
      ['🥗', 'salad', 'healthy food rau'],
      ['🍓', 'strawberry', 'fruit berry dau tay'],
      ['🍑', 'peach', 'fruit dao'],
      ['🍋', 'lemon', 'fruit chanh'],
      ['🥑', 'avocado', 'fruit bo'],
      ['🍺', 'beer mug', 'beer cheers bia nhau ビール'],
      ['🥂', 'clinking glasses', 'toast celebrate cung ly chuc mung'],
    ],
  },
  {
    id: 'activities',
    icon: '🎉',
    labelKey: 'chat.emojiCategoryActivities',
    entries: [
      ['🎉', 'party popper', 'party congrats chuc mung おめでとう'],
      ['🎊', 'confetti', 'celebrate party tung hoa'],
      ['🏆', 'trophy', 'win award champion cup vo dich'],
      ['🥇', 'gold medal', 'first winner huy chuong vang'],
      ['⚽', 'soccer', 'football bong da'],
      ['🏀', 'basketball', 'sport bong ro'],
      ['🎮', 'video game', 'gaming play choi game ゲーム'],
      ['🎧', 'headphones', 'music audio focus nghe nhac'],
      ['🎵', 'musical note', 'music song nhac'],
      ['🎬', 'clapper board', 'video movie phim'],
      ['🎨', 'artist palette', 'design art ve thiet ke'],
      ['📸', 'camera flash', 'photo chup anh'],
      ['✈️', 'airplane', 'travel flight du lich may bay 旅行'],
      ['🚗', 'car', 'drive xe o to'],
      ['🚲', 'bicycle', 'bike dap xe'],
      ['🏕️', 'camping', 'camp nature cam trai'],
      ['🏖️', 'beach', 'vacation bien nghi mat'],
      ['🏔️', 'mountain', 'hike nui'],
      ['🎁', 'wrapped gift', 'present qua tang'],
      ['🎈', 'balloon', 'party bong bay'],
    ],
  },
  {
    id: 'tech',
    icon: '💻',
    labelKey: 'chat.emojiCategoryTech',
    entries: [
      ['💻', 'laptop', 'code dev computer work may tinh パソコン'],
      ['🖥️', 'desktop', 'monitor pc screen man hinh'],
      ['⌨️', 'keyboard', 'type code dev ban phim'],
      ['🖱️', 'mouse', 'click computer chuot'],
      ['📱', 'mobile phone', 'phone app android ios dien thoai スマホ'],
      ['⚙️', 'gear', 'settings config system cai dat'],
      ['🛠️', 'hammer wrench', 'build tools dev sua chua'],
      ['🔧', 'wrench', 'fix tool config sua loi'],
      ['🧪', 'test tube', 'test experiment qa kiem thu'],
      ['🧬', 'dna', 'science core'],
      ['🚀', 'rocket', 'launch ship deploy fast ten lua'],
      ['🛰️', 'satellite', 'signal network ve tinh'],
      ['📡', 'antenna', 'stream broadcast song'],
      ['🔋', 'battery', 'power energy pin'],
      ['🔌', 'plug', 'connect power cam dien'],
      ['💡', 'light bulb', 'idea tip y tuong sang kien'],
      ['📦', 'package', 'build npm release docker goi'],
      ['📁', 'folder', 'folder files docs thu muc'],
      ['📄', 'document', 'page file blog tai lieu'],
      ['📝', 'memo', 'note write post ghi chu'],
      ['📚', 'books', 'learn docs read sach hoc'],
      ['📌', 'pushpin', 'pin important ghim'],
      ['🔗', 'link', 'url share lien ket'],
      ['🔒', 'locked', 'security auth private khoa bao mat'],
      ['🔑', 'key', 'token secret access chia khoa'],
      ['🐛', 'bug', 'error debug fix loi bug バグ'],
      ['📅', 'calendar', 'date schedule meeting lich'],
      ['⏰', 'alarm clock', 'time deadline gio'],
      ['🌐', 'globe', 'web internet global mang'],
    ],
  },
  {
    id: 'flags',
    icon: '🇻🇳',
    labelKey: 'chat.emojiCategoryFlags',
    entries: [
      ['🇻🇳', 'vietnam', 'vietnam vn viet nam ベトナム'],
      ['🇯🇵', 'japan', 'japan jp nhat ban 日本'],
      ['🇺🇸', 'united states', 'usa us my hoa ky アメリカ'],
      ['🇬🇧', 'united kingdom', 'uk anh quoc'],
      ['🇰🇷', 'south korea', 'korea kr han quoc 韓国'],
      ['🇸🇬', 'singapore', 'singapore sg'],
      ['🇫🇷', 'france', 'france fr phap'],
      ['🇩🇪', 'germany', 'germany de duc'],
      ['🇨🇦', 'canada', 'canada ca'],
      ['🇦🇺', 'australia', 'australia au uc'],
      ['🏳️‍🌈', 'rainbow flag', 'pride rainbow co'],
      ['🏁', 'checkered flag', 'finish race ve dich'],
      ['🚩', 'red flag', 'warning alert canh bao'],
      ['👨‍👩‍👧‍👦', 'family', 'family gia dinh 家族'],
      ['☕💻', 'code and cafe', 'code cafe dev blog ca phe'],
      ['🚀🔥', 'ship it', 'deploy launch chay hang'],
    ],
  },
];

interface IndexedEmojiItem extends EmojiItem {
  searchHaystack: string;
}

const INDEXED_EMOJI_CATALOG: readonly IndexedEmojiItem[] = CATEGORY_META.flatMap((cat) =>
  cat.entries.map(([emoji, name, kw]) => {
    const keywords = kw ? kw.split(' ').filter((w) => w.length > 0) : [];
    return {
      emoji,
      name,
      keywords,
      category: cat.id,
      searchHaystack: buildNormalizedHaystack([emoji, name, kw, cat.id]),
    };
  }),
);

export const EMOJI_CATALOG: readonly EmojiItem[] = INDEXED_EMOJI_CATALOG;

export const EMOJI_CATEGORIES: readonly EmojiCategory[] = CATEGORY_META.map((cat) => ({
  id: cat.id,
  icon: cat.icon,
  labelKey: cat.labelKey,
  emojis: cat.entries.map(([emoji]) => emoji),
}));

export function searchEmojis(query: string): EmojiItem[] {
  const trimmed = query.trim();
  if (!trimmed) {
    return [...EMOJI_CATALOG];
  }
  const tokens = tokenizeSearchQuery(trimmed);
  return INDEXED_EMOJI_CATALOG.filter(
    (item) =>
      item.emoji.includes(trimmed) ||
      (tokens.length > 0 && matchesNormalizedSearch(item.searchHaystack, tokens)),
  );
}

export function getEmojisByCategory(category: NonRecentEmojiCategoryId): readonly string[] {
  return EMOJI_CATEGORIES.find((cat) => cat.id === category)?.emojis ?? [];
}

export const RECENT_EMOJIS_STORAGE_KEY = 'chat_recent_emojis';
const LEGACY_RECENT_EMOJIS_STORAGE_KEY = 'codeandcafe_mobile_recent_emojis';
const MAX_RECENT_EMOJIS = 24;

let inMemoryRecentEmojis: string[] | null = null;

function parseRecentEmojisJson(raw: string | null): string[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .slice(0, MAX_RECENT_EMOJIS);
    }
  } catch {
    // Ignore invalid JSON
  }
  return [];
}

function readRecentFromStorage(): string[] {
  'background only';
  const raw = getNativeStorageItem(RECENT_EMOJIS_STORAGE_KEY, LEGACY_RECENT_EMOJIS_STORAGE_KEY);
  return parseRecentEmojisJson(raw);
}

function writeRecentToStorage(emojis: string[]): void {
  'background only';
  setNativeStorageItem(
    RECENT_EMOJIS_STORAGE_KEY,
    JSON.stringify(emojis),
    LEGACY_RECENT_EMOJIS_STORAGE_KEY,
  );
}

export function getRecentEmojis(): string[] {
  'background only';
  if (inMemoryRecentEmojis === null) {
    inMemoryRecentEmojis = readRecentFromStorage();
  }
  return [...inMemoryRecentEmojis];
}

export async function hydrateRecentEmojis(): Promise<string[]> {
  'background only';
  const raw = await hydrateNativeStorageKey(
    RECENT_EMOJIS_STORAGE_KEY,
    LEGACY_RECENT_EMOJIS_STORAGE_KEY,
  );
  const parsed = parseRecentEmojisJson(raw);
  if (parsed.length > 0) {
    const merged = Array.from(new Set([...(inMemoryRecentEmojis ?? []), ...parsed])).slice(
      0,
      MAX_RECENT_EMOJIS,
    );
    inMemoryRecentEmojis = merged;
  } else if (inMemoryRecentEmojis === null) {
    inMemoryRecentEmojis = [];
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

export function clearRecentEmojis(): string[] {
  'background only';
  inMemoryRecentEmojis = [];
  removeNativeStorageItem(RECENT_EMOJIS_STORAGE_KEY, LEGACY_RECENT_EMOJIS_STORAGE_KEY);
  return [];
}

export function resetRecentEmojisForTest(): void {
  inMemoryRecentEmojis = null;
  resetNativeStorageForTest([RECENT_EMOJIS_STORAGE_KEY, LEGACY_RECENT_EMOJIS_STORAGE_KEY]);
}
