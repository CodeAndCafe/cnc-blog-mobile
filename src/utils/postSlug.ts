import type { IPostItem, IPostTranslations, LanguageCode } from '../types/models';
import { POST_LOCALE_ORDER, isSupportedPostLocale } from './postLocalization';

export interface SpeakingURLOptions {
  separator: string;
  englishSymbols: boolean;
  truncate: number | null;
  exactV7Quirks: boolean;
}

export const POST_SLUG_OPTIONS: SpeakingURLOptions = {
  separator: '-',
  englishSymbols: false,
  truncate: 120,
  exactV7Quirks: true,
};

const SLUG_FALLBACK_LOCALES: readonly LanguageCode[] = ['en', 'vi', 'ja'] as const;

const SYMBOL_MAP_EN: Readonly<Record<string, string>> = {
  '∆': 'delta',
  '∞': 'infinity',
  '♥': 'love',
  '&': 'and',
  '|': 'or',
  '<': 'less than',
  '>': 'greater than',
  '∑': 'sum',
  '¤': 'currency',
};

const SINGLE_DIATRIC_CHARS = new Set<string>([
  '\u102C',
  '\u102B',
  '\u1031',
  '\u1032',
  '\u102D',
  '\u102E',
  '\u102F',
  '\u1030',
  '\u103A',
  '\u1036',
]);

const DIATRIC_MAP: Readonly<Record<string, string>> = {
  '\u102C': 'a',
  '\u102B': 'a',
  '\u1031': 'e',
  '\u1032': 'e',
  '\u101A\u103A': 'e',
  '\u102D': 'i',
  '\u102E': 'i',
  '\u100A\u103A': 'i',
  '\u102D\u102F': 'o',
  '\u102F': 'u',
  '\u1030': 'u',
  '\u1031\u102B\u1004\u103A': 'aung',
  '\u1031\u102C\u1004\u103A': 'aung',
  '\u1031\u102C': 'aw',
  '\u1031\u102C\u103A': 'aw',
  '\u1031\u102B': 'aw',
  '\u1031\u102B\u103A': 'aw',
  '\u103A': '\u103A',
  '\u1000\u103A': 'et',
  '\u102D\u102F\u1000\u103A': 'aik',
  '\u1031\u102C\u1000\u103A': 'auk',
  '\u1004\u103A': 'in',
  '\u1009\u103A': 'in',
  '\u102D\u102F\u1004\u103A': 'aing',
  '\u1005\u103A': 'it',
  '\u1031\u1010\u103A': 'it',
  '\u1010\u103A': 'at',
  '\u1015\u103A': 'at',
  '\u102D\u1010\u103A': 'eik',
  '\u102D\u1015\u103A': 'eik',
  '\u102F\u1010\u103A': 'ok',
  '\u102D\u102F\u1012\u103A': 'ok',
  '\u102F\u1015\u103A': 'ok',
  '\u103D\u1010\u103A': 'ut',
  '\u103D\u1015\u103A': 'ut',
  '\u1012\u103A': 'd',
  '\u102F\u1012\u103A': 'ait',
  '\u1014\u103A': 'an',
  '\u102C\u1014\u103A': 'an',
  '\u1019\u103A': 'an',
  '\u1036': 'an',
  '\u102D\u1014\u103A': 'ein',
  '\u102D\u1019\u103A': 'ein',
  '\u102D\u1036': 'ein',
  '\u102F\u1014\u103A': 'on',
  '\u102F\u1019\u103A': 'on',
  '\u102F\u1036': 'on',
  '\u103D\u1014\u103A': 'un',
  '\u103D\u1019\u103A': 'un',
  '\u1014\u103A\u102F\u1015\u103A': 'nub',
  '\u102D\u102F\u101C\u103A': 'ol',
  '\u07A6\u0787\u07B0': 'ah',
  '\u07A6\u0781\u07B0': 'ah',
};

const CHAR_MAP_GROUPS: ReadonlyArray<readonly [string, string]> = [
  ['ÀÁÂÃÅΑΆĀĄĂАẢẲẨẠẤẦẬẪẮẰẶẴ', 'A'],
  ['Ä', 'Ae'],
  ['Æ', 'AE'],
  ['ÇČĆЦЋ', 'C'],
  ['ÈÉÊËĚΕΈĒĘЕЭẸẼẺẾỀỆỄỂ', 'E'],
  ['ÌÍÎÏΗΙΊΉΪĪІИİỊĨ', 'I'],
  ['ÐĎΔДĐ', 'D'],
  ['ÑŇΝŅŃН', 'N'],
  ['ÒÓÔÕŐØΟΌΏОỐỒỔỘỖƠỚỜỢỠ', 'O'],
  ['Ö', 'Oe'],
  ['ÙÚÛŰŮŪУỦỤŨƯỨỪỰỮ', 'U'],
  ['Ü', 'Ue'],
  ['ÝΥΎΫЫỲỴỸ', 'Y'],
  ['ÞΘ', 'TH'],
  ['ß', 'ss'],
  ['àáâãåاأءعى\u064Eအއޢ\u07A6αάāąăаảẳẩạấầậẫắằặẵª', 'a'],
  ['äæ', 'ae'],
  ['çčćцћ', 'c'],
  ['èéêëئ\u0650ဧě\u07ACεέēęеэẹẽẻếềệễể', 'e'],
  ['ìíîïإဣ\u07A8ηιίήϊΐīіиıịĩỉỈ', 'i'],
  ['ðدဍဒďޑޟδдđ∂', 'd'],
  ['ñنနňނνņńн', 'n'],
  ['òóôõőø\u07AEοωόώоọỌốồổộỗơớờợỡỞở˚º', 'o'],
  ['öœ', 'oe'],
  ['ùúûűؤ\u064Fဉů\u07AAūуủụũưứừựữử', 'u'],
  ['ü', 'ue'],
  ['ýÿيယ\u103CޔυύΰϋыỷỶỳỵỹ', 'y'],
  ['þثذသތޛθ', 'th'],
  ['ẞ', 'SS'],
  ['آ\u07A7', 'aa'],
  ['بဗބб', 'b'],
  ['تطဋတťޓޠτțţт', 't'],
  ['جޖйјЈ', 'j'],
  ['حهةဟ\u103Eހх', 'h'],
  ['خခޚ', 'kh'],
  ['رřރρрŕ', 'r'],
  ['زظဇžޒޜޡζźżз', 'z'],
  ['سصစšސޞσςśșсş', 's'],
  ['شށޝшщ', 'sh'],
  ['ضދ', 'dh'],
  ['غޣ', 'gh'],
  ['فފφфƒ', 'f'],
  ['قޤ', 'q'],
  ['كကކκķĶк', 'k'],
  ['لလލλļłлľĺ', 'l'],
  ['مမމμм', 'm'],
  ['وဝ\u103Dޥ', 'w'],
  ['ﻻဠ', 'la'],
  ['ﻷﻵ', 'laa'],
  ['ﻹ', 'lai'],
  ['\u064B', 'an'],
  ['\u064D', 'en'],
  ['\u064C', 'on'],
  ['\u0652\u1039\u1037\u1038\u07B0ъьЪЬ', ''],
  ['٠၀', '0'],
  ['١၁', '1'],
  ['٢၂', '2'],
  ['٣၃', '3'],
  ['٤၄', '4'],
  ['٥၅', '5'],
  ['٦၆', '6'],
  ['٧၇', '7'],
  ['٨၈', '8'],
  ['٩၉', '9'],
  ['ဂގγģґгğ', 'g'],
  ['ဃ', 'ga'],
  ['င', 'ng'],
  ['ဆ', 'sa'],
  ['ည', 'ny'],
  ['ဌထ', 'ta'],
  ['ဎဓ', 'da'],
  ['ဏ', 'na'],
  ['ပޕπп', 'p'],
  ['ဖ', 'pa'],
  ['ဘ', 'ba'],
  ['ရ\u103Bя', 'ya'],
  ['၏', '-e'],
  ['ဤ', '-i'],
  ['ဦ', '-u'],
  ['ဩဪ', 'aw'],
  ['ŘΡРŔ', 'R'],
  ['ŠΣŚȘСŞ', 'S'],
  ['ŤΤȚŢТ', 'T'],
  ['ŽΖŹŻЗ', 'Z'],
  ['ޅ', 'lh'],
  ['ވβв', 'v'],
  ['ޏ', 'gn'],
  ['ޗч', 'ch'],
  ['ޘ', 'tt'],
  ['ޙ', 'hh'],
  ['\u07A9', 'ee'],
  ['\u07AB', 'oo'],
  ['\u07AD', 'ey'],
  ['\u07AF', 'oa'],
  ['ξ', 'ks'],
  ['χ', 'x'],
  ['ψ', 'ps'],
  ['ΒБ', 'B'],
  ['ΓĢҐГĞ', 'G'],
  ['ΚК', 'K'],
  ['ΛĻŁЛĽĹ', 'L'],
  ['ΜМ', 'M'],
  ['Ξ', 'KS'],
  ['ΠП', 'P'],
  ['ΦФ', 'F'],
  ['Χ', 'X'],
  ['Ψ', 'PS'],
  ['Ω', 'W'],
  ['Ќ', 'Kj'],
  ['ќ', 'kj'],
  ['Љ', 'Lj'],
  ['љ', 'lj'],
  ['Њ', 'Nj'],
  ['њ', 'nj'],
  ['Є', 'Ye'],
  ['Ї', 'Yi'],
  ['є', 'ye'],
  ['ї', 'yi'],
  ['ё', 'yo'],
  ['ж', 'zh'],
  ['ю', 'yu'],
  ['В', 'V'],
  ['Ё', 'Yo'],
  ['Ж', 'Zh'],
  ['Й', 'J'],
  ['Х', 'H'],
  ['Ч', 'Ch'],
  ['ШЩ', 'Sh'],
  ['Ю', 'Yu'],
  ['Я', 'Ya'],
  ['ђ', 'dj'],
  ['џ', 'dz'],
  ['Ђ', 'Dj'],
  ['Џ', 'Dz'],
  // speakingurl@7.0.0 quirk: 'Ử' maps to 'ư', which sanitizes into separator.
  ['Ử', 'ư'],
  // Punctuation symbols
  ['“”', '"'],
  ['‘’', "'"],
  ['™', '(TM)'],
  ['©', '(C)'],
  ['Œ', 'OE'],
  ['®', '(R)'],
  ['†', '+'],
  ['℠', '(SM)'],
  ['…', '...'],
  ['•', '*'],
  ['၊', ','],
  ['။', '.'],
  // Currencies are always active even when englishSymbols is false.
  ['$', 'USD'],
  ['€', 'EUR'],
  ['₢', 'BRN'],
  ['₣', 'FRF'],
  ['£', 'GBP'],
  ['₤', 'ITL'],
  ['₦', 'NGN'],
  ['₧', 'ESP'],
  ['₩', 'KRW'],
  ['₪', 'ILS'],
  ['₫', 'VND'],
  ['₭', 'LAK'],
  ['₮', 'MNT'],
  ['₯', 'GRD'],
  ['₱', 'ARS'],
  ['₲', 'PYG'],
  ['₳', 'ARA'],
  ['₴', 'UAH'],
  ['₵', 'GHS'],
  ['¢', 'cent'],
  ['¥元', 'CNY'],
  ['円', 'YEN'],
  ['﷼', 'IRR'],
  ['₠', 'EWE'],
  ['฿', 'THB'],
  ['₨₹', 'INR'],
  ['₰', 'PF'],
];

const CHAR_MAP: Map<string, string> = (() => {
  const map = new Map<string, string>();
  for (const [chars, replacement] of CHAR_MAP_GROUPS) {
    for (const ch of chars) {
      map.set(ch, replacement);
    }
  }
  return map;
})();

function isJSWhitespaceCodePoint(cp: number): boolean {
  if ((cp >= 0x09 && cp <= 0x0d) || cp === 0x20 || (cp >= 0x2000 && cp <= 0x200a)) {
    return true;
  }
  switch (cp) {
    case 0x00a0:
    case 0x1680:
    case 0x2028:
    case 0x2029:
    case 0x202f:
    case 0x205f:
    case 0x3000:
    case 0xfeff:
      return true;
    default:
      return false;
  }
}

function isJSWhitespaceChar(ch: string): boolean {
  const cp = ch.codePointAt(0);
  return cp !== undefined && isJSWhitespaceCodePoint(cp);
}

function trimJSWhitespace(input: string): string[] {
  const chars = Array.from(input);
  let start = 0;
  let end = chars.length;
  while (start < end && isJSWhitespaceChar(chars[start])) {
    start += 1;
  }
  while (end > start && isJSWhitespaceChar(chars[end - 1])) {
    end -= 1;
  }
  return chars.slice(start, end);
}

function isASCIIAlnum(ch: string): boolean {
  if (ch.length !== 1) {
    return false;
  }
  const code = ch.charCodeAt(0);
  return (
    (code >= 97 && code <= 122) ||
    (code >= 65 && code <= 90) ||
    (code >= 48 && code <= 57)
  );
}

function hasASCIIAlnum(s: string): boolean {
  for (const ch of s) {
    if (isASCIIAlnum(ch)) {
      return true;
    }
  }
  return false;
}

function isLookAheadChar(ch: string): boolean {
  return ch === '\u103A' || ch === '\u07B0';
}

function lookupCharMap(ch: string, exactV7Quirks: boolean): string | undefined {
  if (!exactV7Quirks) {
    if (ch === 'ỏ') return 'o';
    if (ch === 'Ỏ') return 'O';
    if (ch === 'Ử') return 'U';
  }
  return CHAR_MAP.get(ch);
}

function lookupDiatricMap(seq: string): string {
  return DIATRIC_MAP[seq] ?? 'undefined';
}

// Exact port of backend Go slug.SpeakingURL (speakingurl@7.0.0).
export function speakingURL(
  input: string,
  opts: SpeakingURLOptions = POST_SLUG_OPTIONS,
): string {
  const sep = opts.separator;
  const chars = trimJSWhitespace(input || '');
  const raw: string[] = [];
  let diatricString = '';
  let lastWasSymbol = false;
  let lastWasDiatric = false;

  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    let piece = '';
    const mapped = lookupCharMap(ch, opts.exactV7Quirks);

    if (mapped !== undefined) {
      if (i + 1 < chars.length && isLookAheadChar(chars[i + 1])) {
        diatricString += ch;
      } else if (lastWasDiatric) {
        piece += lookupDiatricMap(diatricString) + mapped;
        diatricString = '';
      } else {
        if (lastWasSymbol && hasASCIIAlnum(mapped)) {
          piece += ' ';
        }
        piece += mapped;
      }
      lastWasSymbol = false;
      lastWasDiatric = false;
    } else if (SINGLE_DIATRIC_CHARS.has(ch)) {
      diatricString += ch;
      if (i + 1 === chars.length) {
        piece += lookupDiatricMap(diatricString);
      }
      lastWasDiatric = true;
    } else if (opts.englishSymbols && Object.prototype.hasOwnProperty.call(SYMBOL_MAP_EN, ch)) {
      const sym = SYMBOL_MAP_EN[ch];
      const prevAlnum = raw.length > 0 && isASCIIAlnum(raw[raw.length - 1]);
      if (lastWasSymbol || prevAlnum) {
        piece += sep;
      }
      piece += sym;
      if (i + 1 < chars.length && isASCIIAlnum(chars[i + 1])) {
        piece += sep;
      }
      lastWasSymbol = true;
    } else {
      if (lastWasDiatric) {
        piece += lookupDiatricMap(diatricString) + ch;
        diatricString = '';
        lastWasDiatric = false;
      } else {
        if (lastWasSymbol && isASCIIAlnum(ch)) {
          piece += ' ';
        }
        piece += ch;
      }
      lastWasSymbol = false;
    }

    for (const pc of piece) {
      if (
        isASCIIAlnum(pc) ||
        pc === '_' ||
        pc === '-' ||
        pc === sep ||
        isJSWhitespaceChar(pc)
      ) {
        raw.push(pc);
      } else {
        raw.push(sep);
      }
    }
  }

  let collapsed: string[] = [];
  let prevSep = true;
  for (const c of raw) {
    if (c === sep || isJSWhitespaceChar(c)) {
      if (!prevSep) {
        collapsed.push(sep);
        prevSep = true;
      }
    } else {
      collapsed.push(c);
      prevSep = false;
    }
  }
  if (collapsed.length > 0 && collapsed[collapsed.length - 1] === sep) {
    collapsed.pop();
  }

  if (opts.truncate !== null && opts.truncate > 1 && collapsed.length > opts.truncate) {
    const limit = opts.truncate;
    const lucky = collapsed[limit] === sep;
    collapsed = collapsed.slice(0, limit);
    if (!lucky) {
      let lastSep = -1;
      for (let i = collapsed.length - 1; i >= 0; i -= 1) {
        if (collapsed[i] === sep) {
          lastSep = i;
          break;
        }
      }
      if (lastSep >= 0) {
        collapsed = collapsed.slice(0, lastSep);
      } else if (opts.exactV7Quirks) {
        collapsed = collapsed.slice(0, collapsed.length - 1);
      }
    }
  }

  let out = '';
  for (const c of collapsed) {
    const code = c.charCodeAt(0);
    if (c.length === 1 && code >= 65 && code <= 90) {
      out += String.fromCharCode(code + 32);
    } else {
      out += c;
    }
  }
  return out;
}

// Exact parity with backend Go slug.GeneratePostSlug (separator '-', truncate 120, ExactV7Quirks true).
export function generatePostSlug(title: string): string {
  return speakingURL(title, POST_SLUG_OPTIONS);
}

// Exact parity with backend Go base.UUIDRandomSuffix(postID, 8).
export function uuidRandomSuffix(postId: string, length = 8): string {
  const simple = (postId || '').trim().replace(/-/g, '').toLowerCase();
  if (!simple) {
    return '';
  }
  if (length <= 0 || length >= simple.length) {
    return simple;
  }
  return simple.slice(simple.length - length);
}

// Exact parity with backend computePostSlugBase(title, translations) using ["en", "vi", "ja"] fallback.
export function computePostSlugBase(
  title: string,
  translations?: IPostTranslations | null,
): string {
  const primary = generatePostSlug(title || '');
  if (primary) {
    return primary;
  }
  if (translations && typeof translations === 'object') {
    for (const fallbackLoc of SLUG_FALLBACK_LOCALES) {
      const entry = translations[fallbackLoc];
      if (entry && typeof entry.title === 'string') {
        const candidate = generatePostSlug(entry.title);
        if (candidate) {
          return candidate;
        }
      }
    }
  }
  return '';
}

// Exact parity with backend buildUniquePostSlug(postID, title, translations).
export function buildUniquePostSlug(
  postId: string,
  title: string,
  translations?: IPostTranslations | null,
): string {
  const shortId = uuidRandomSuffix(postId, 8);
  const baseSlug = computePostSlugBase(title, translations);
  if (!baseSlug) {
    return shortId ? `post-${shortId}` : 'post';
  }
  return shortId ? `${baseSlug}-${shortId}` : baseSlug;
}

function buildEffectiveTranslationsForSlug(
  title: string,
  translations?: IPostTranslations | null,
  defaultLocale?: LanguageCode | null,
): IPostTranslations {
  const effective: IPostTranslations = {};
  if (translations && typeof translations === 'object') {
    for (const loc of POST_LOCALE_ORDER) {
      const entry = translations[loc];
      if (entry && typeof entry.title === 'string' && entry.title.trim().length > 0) {
        effective[loc] = {
          title: entry.title,
          description: typeof entry.description === 'string' ? entry.description : '',
          ...(typeof entry.content === 'string' ? { content: entry.content } : {}),
        };
      }
    }
  }
  const safeDefault: LanguageCode = isSupportedPostLocale(defaultLocale) ? defaultLocale : 'vi';
  if (!effective[safeDefault] && title.trim().length > 0) {
    effective[safeDefault] = { title, description: '' };
  }
  return effective;
}

export interface PreviewUpdatedPostSlugInput {
  existingId: string;
  existingSlug: string;
  existingTitle: string;
  existingTranslations?: IPostTranslations | null;
  existingDefaultLocale?: LanguageCode | null;
  nextTitle: string;
  nextTranslations?: IPostTranslations | null;
  nextDefaultLocale?: LanguageCode | null;
}

export interface PostSlugPreviewResult {
  currentSlug: string;
  nextSlug: string;
  willChange: boolean;
  prevBase: string;
  nextBase: string;
}

// Exact No-Churn parity with backend PUT/PATCH /api/posts/{slug}:
// - If effective slug base is unchanged, returns existingSlug unchanged (protects legacy slugs and non-title edits).
// - If effective slug base changed, returns buildUniquePostSlug(existingId, nextTitle, nextTranslations).
export function previewUpdatedPostSlug(
  input: PreviewUpdatedPostSlugInput,
): PostSlugPreviewResult {
  const currentSlug = (input.existingSlug || '').trim();
  const existingEffective = buildEffectiveTranslationsForSlug(
    input.existingTitle || '',
    input.existingTranslations,
    input.existingDefaultLocale,
  );
  const nextEffective = buildEffectiveTranslationsForSlug(
    input.nextTitle || '',
    input.nextTranslations,
    input.nextDefaultLocale ?? input.existingDefaultLocale,
  );

  const prevBase = computePostSlugBase(input.existingTitle || '', existingEffective);
  const hasAnyNextTitle =
    (input.nextTitle || '').trim().length > 0 || Object.keys(nextEffective).length > 0;
  if (!hasAnyNextTitle) {
    return {
      currentSlug,
      nextSlug: currentSlug,
      willChange: false,
      prevBase,
      nextBase: prevBase,
    };
  }

  const nextBase = computePostSlugBase(input.nextTitle || '', nextEffective);
  if (prevBase === nextBase) {
    return {
      currentSlug,
      nextSlug: currentSlug,
      willChange: false,
      prevBase,
      nextBase,
    };
  }

  const candidate = buildUniquePostSlug(input.existingId, input.nextTitle || '', nextEffective);
  const nextSlug = candidate || currentSlug;
  return {
    currentSlug,
    nextSlug,
    willChange: Boolean(nextSlug && currentSlug && nextSlug !== currentSlug),
    prevBase,
    nextBase,
  };
}

export interface DraftLocaleLike {
  title: string;
  description: string;
  content: string;
}

// Computes live canonical slug preview from NewPostScreen's multilingual editor drafts.
export function previewDraftPostSlug(
  editingPost: Pick<
    IPostItem,
    'id' | '_id' | 'slug' | 'title' | 'translations' | 'defaultLocale'
  > | null,
  drafts: Record<LanguageCode, DraftLocaleLike>,
  defaultLocale: LanguageCode,
  activeLocale: LanguageCode,
): PostSlugPreviewResult | null {
  if (!editingPost?.slug?.trim()) {
    return null;
  }

  const defaultDraft = drafts[defaultLocale];
  const defaultTitleTrimmed = defaultDraft.title.trim();
  const defaultDraftCompletelyEmpty =
    !defaultTitleTrimmed &&
    !defaultDraft.description.trim() &&
    !defaultDraft.content.trim();

  // If the author temporarily cleared the default-locale title while description/content remain,
  // hold the current slug steady instead of flashing a fallback locale slug mid-typing.
  if (!defaultTitleTrimmed && !defaultDraftCompletelyEmpty) {
    const existingEffective = buildEffectiveTranslationsForSlug(
      editingPost.title || '',
      editingPost.translations,
      editingPost.defaultLocale,
    );
    const prevBase = computePostSlugBase(editingPost.title || '', existingEffective);
    return {
      currentSlug: editingPost.slug.trim(),
      nextSlug: editingPost.slug.trim(),
      willChange: false,
      prevBase,
      nextBase: prevBase,
    };
  }

  const nextTranslations: IPostTranslations = {};
  const titledLocales: LanguageCode[] = [];
  for (const loc of POST_LOCALE_ORDER) {
    const d = drafts[loc];
    const cleanTitle = d.title.trim();
    if (cleanTitle) {
      titledLocales.push(loc);
      nextTranslations[loc] = {
        title: cleanTitle,
        description: d.description.trim(),
        ...(d.content.trim() ? { content: d.content.trim() } : {}),
      };
    }
  }

  const effectiveDefaultLocale: LanguageCode = titledLocales.includes(defaultLocale)
    ? defaultLocale
    : titledLocales.includes(activeLocale)
      ? activeLocale
      : (titledLocales[0] ?? defaultLocale);

  const nextTitle = nextTranslations[effectiveDefaultLocale]?.title ?? '';

  return previewUpdatedPostSlug({
    existingId: editingPost.id || editingPost._id || '',
    existingSlug: editingPost.slug,
    existingTitle: editingPost.title || '',
    existingTranslations: editingPost.translations,
    existingDefaultLocale: editingPost.defaultLocale,
    nextTitle,
    nextTranslations,
    nextDefaultLocale: effectiveDefaultLocale,
  });
}
