import {
  ALLOWED_STORAGE_KEYS,
  POST_CACHE_MAX_CHARS,
  POST_CACHE_MAX_KEYS,
  POST_CACHE_PREFIX,
  POST_LIST_PAGE_SIZE,
  POST_LIST_STALE_MS,
  STORAGE_PREFIX,
  type InitialPostListCachePayload,
} from './shellTypes';

export function fallbackStorageGet(key: string): string | undefined {
  if (!ALLOWED_STORAGE_KEYS.has(key)) return undefined;
  try {
    const value = window.localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    return value !== null && value !== '' ? value : undefined;
  } catch {
    return undefined;
  }
}

export function fallbackStorageSet(key: string, value: string): void {
  if (!ALLOWED_STORAGE_KEYS.has(key)) return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${key}`, value);
  } catch {
    // Ignore WebView storage restrictions.
  }
}

export function fallbackStorageRemove(key: string): void {
  if (!ALLOWED_STORAGE_KEYS.has(key)) return;
  try {
    window.localStorage.removeItem(`${STORAGE_PREFIX}${key}`);
  } catch {
    // Ignore WebView storage restrictions.
  }
}

export function sanitizeCacheKey(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128 || !/^[a-zA-Z0-9_.:-]+$/.test(trimmed)) {
    return '';
  }
  return trimmed;
}

export function postCacheGet(rawKey: unknown): string | null {
  const key = sanitizeCacheKey(rawKey);
  if (!key) return null;
  try {
    const val = window.localStorage.getItem(`${POST_CACHE_PREFIX}${key}`);
    return typeof val === 'string' && val.length > 0 ? val : null;
  } catch {
    return null;
  }
}

export function postCacheSet(rawKey: unknown, rawValue: unknown): boolean {
  const key = sanitizeCacheKey(rawKey);
  const value = typeof rawValue === 'string' ? rawValue : '';
  if (!key || !value || value.length > POST_CACHE_MAX_CHARS) {
    return false;
  }
  try {
    const fullKey = `${POST_CACHE_PREFIX}${key}`;
    const existingKeys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(POST_CACHE_PREFIX) && k !== fullKey) {
        existingKeys.push(k);
      }
    }
    while (existingKeys.length >= POST_CACHE_MAX_KEYS) {
      const oldest = existingKeys.shift();
      if (oldest) {
        window.localStorage.removeItem(oldest);
      }
    }
    window.localStorage.setItem(fullKey, value);
    return true;
  } catch {
    return false;
  }
}

export function postCacheRemove(rawKey: unknown): boolean {
  const key = sanitizeCacheKey(rawKey);
  if (!key) return false;
  try {
    window.localStorage.removeItem(`${POST_CACHE_PREFIX}${key}`);
    return true;
  } catch {
    return false;
  }
}

export function postCacheClear(rawPrefix?: unknown): boolean {
  const subPrefix = sanitizeCacheKey(rawPrefix);
  const targetPrefix = `${POST_CACHE_PREFIX}${subPrefix}`;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(targetPrefix)) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) {
      window.localStorage.removeItem(k);
    }
    return true;
  } catch {
    return false;
  }
}

export function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function readPreloadedPostListCache(
  apiBaseUrl?: string,
  token?: string,
): string | undefined {
  const normalizedBase = (apiBaseUrl || '').trim().replace(/\/+$/, '').toLowerCase();
  const baseScope = normalizedBase ? fnv1aHash(normalizedBase) : 'rel';
  const trimmedToken = typeof token === 'string' ? token.trim() : '';
  const authScope = trimmedToken ? `u_${fnv1aHash(trimmedToken)}` : 'anon';
  const persistKey = `list_${baseScope}_${authScope}_1_${POST_LIST_PAGE_SIZE}`;
  const raw = postCacheGet(persistKey);
  if (!raw) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(raw) as {
      v?: unknown;
      savedAt?: unknown;
      data?: {
        posts?: unknown;
        totalPosts?: unknown;
        totalPage?: unknown;
        currentPage?: unknown;
      };
    };
    if (
      !parsed ||
      parsed.v !== 1 ||
      typeof parsed.savedAt !== 'number' ||
      !Number.isFinite(parsed.savedAt) ||
      !parsed.data ||
      !Array.isArray(parsed.data.posts)
    ) {
      return undefined;
    }
    const age = Date.now() - parsed.savedAt;
    if (age < 0 || age > POST_LIST_STALE_MS) {
      return undefined;
    }
    const payload: InitialPostListCachePayload = {
      persistKey,
      savedAt: parsed.savedAt,
      data: {
        posts: parsed.data.posts,
        totalPosts:
          typeof parsed.data.totalPosts === 'number' && Number.isFinite(parsed.data.totalPosts)
            ? parsed.data.totalPosts
            : parsed.data.posts.length,
        totalPage:
          typeof parsed.data.totalPage === 'number' && Number.isFinite(parsed.data.totalPage)
            ? parsed.data.totalPage
            : 1,
        currentPage:
          typeof parsed.data.currentPage === 'number' && Number.isFinite(parsed.data.currentPage)
            ? parsed.data.currentPage
            : 1,
      },
    };
    return JSON.stringify(payload);
  } catch {
    return undefined;
  }
}
