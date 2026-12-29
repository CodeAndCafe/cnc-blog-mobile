const COMBINING_MARKS_REGEX = /[\u0300-\u036f]/g;
const WHITESPACE_AND_PUNCT_REGEX = /[\u3000\s/_-]+/g;

function katakanaToHiragana(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCharCode(code - 0x60);
    } else {
      out += input[i];
    }
  }
  return out;
}

export function normalizeSearchText(raw: string): string {
  if (typeof raw !== 'string' || raw.length === 0) {
    return '';
  }
  const replacedD = raw.replace(/\u0111/g, 'd').replace(/\u0110/g, 'd');
  const decomposed =
    typeof replacedD.normalize === 'function' ? replacedD.normalize('NFD') : replacedD;
  const stripped = decomposed.replace(COMBINING_MARKS_REGEX, '');
  const kanaFolded = katakanaToHiragana(stripped);
  return kanaFolded.toLowerCase().replace(WHITESPACE_AND_PUNCT_REGEX, ' ').trim();
}

export function tokenizeSearchQuery(query: string): string[] {
  const normalized = normalizeSearchText(query);
  if (!normalized) {
    return [];
  }
  return normalized.split(' ').filter((token) => token.length > 0);
}

export function matchesNormalizedSearch(
  normalizedHaystack: string,
  tokens: readonly string[],
): boolean {
  if (tokens.length === 0) {
    return true;
  }
  if (!normalizedHaystack) {
    return false;
  }
  for (let i = 0; i < tokens.length; i += 1) {
    if (!normalizedHaystack.includes(tokens[i])) {
      return false;
    }
  }
  return true;
}

export function buildNormalizedHaystack(parts: readonly (string | null | undefined)[]): string {
  const cleaned: string[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (typeof part === 'string' && part.trim().length > 0) {
      cleaned.push(part);
    }
  }
  return normalizeSearchText(cleaned.join(' '));
}
