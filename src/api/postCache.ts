import type { IPostItem, IPostList } from '../types/models';

export const POST_LIST_FRESH_MS = 45_000;
export const POST_LIST_STALE_MS = 15 * 60_000;
export const POST_DETAIL_FRESH_MS = 60_000;
export const POST_DETAIL_STALE_MS = 30 * 60_000;

const MAX_LIST_CACHE_ENTRIES = 20;
const MAX_DETAIL_CACHE_ENTRIES = 60;
const MAX_PERSISTED_DETAILS = 12;
const MAX_PERSISTED_ITEM_CHARS = 120_000;
const LOCAL_STORAGE_PREFIX = 'cnc_post_cache_v1_';
const DETAIL_INDEX_KEY = 'detail_index';

interface NativeBridgeCallLike {
  call?: (
    name: string,
    data: Record<string, unknown>,
    callback?: (...args: unknown[]) => void,
  ) => void;
}

interface CacheEntry<T> {
  data: T;
  savedAt: number;
  hasFullBody?: boolean;
}

interface PersistedEnvelope<T> {
  v: 1;
  savedAt: number;
  data: T;
}

export interface CachedLookupResult<T> {
  data: T;
  isFresh: boolean;
  savedAt: number;
}

const listCache = new Map<string, CacheEntry<IPostList>>();
const detailCache = new Map<string, CacheEntry<IPostItem>>();
const inFlightLists = new Map<string, Promise<IPostList>>();
const inFlightDetails = new Map<string, Promise<IPostItem>>();
const invalidatedPreloadTokens = new Set<string>();

function readGlobalPropsPreloadedPostList(): {
  persistKey: string;
  savedAt: number;
  data: IPostList;
} | null {
  let rawGlobalProps: Record<string, unknown> | undefined;
  try {
    if (typeof lynx !== 'undefined' && lynx) {
      rawGlobalProps = (lynx as unknown as { __globalProps?: Record<string, unknown> })
        .__globalProps;
    }
  } catch {
    // Ignore when lexical lynx is unavailable
  }
  if (!rawGlobalProps) {
    try {
      rawGlobalProps = (
        globalThis as unknown as { lynx?: { __globalProps?: Record<string, unknown> } }
      ).lynx?.__globalProps;
    } catch {
      // Ignore
    }
  }
  let candidate = rawGlobalProps?.initialPostListCache;
  if (typeof candidate === 'string' && candidate.length > 0) {
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return null;
    }
  }
  if (!candidate || typeof candidate !== 'object') {
    return null;
  }
  const rec = candidate as {
    persistKey?: unknown;
    savedAt?: unknown;
    data?: unknown;
  };
  if (
    typeof rec.persistKey !== 'string' ||
    !rec.persistKey ||
    typeof rec.savedAt !== 'number' ||
    !Number.isFinite(rec.savedAt) ||
    !rec.data ||
    typeof rec.data !== 'object'
  ) {
    return null;
  }
  const data = rec.data as IPostList;
  if (!Array.isArray(data.posts)) {
    return null;
  }
  return {
    persistKey: rec.persistKey,
    savedAt: rec.savedAt,
    data,
  };
}

function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function getAuthScope(token?: string | null): string {
  const trimmed = typeof token === 'string' ? token.trim() : '';
  return trimmed ? `u_${fnv1aHash(trimmed)}` : 'anon';
}

export function getBaseScope(baseUrl: string): string {
  const normalized = (baseUrl || '').trim().replace(/\/+$/, '').toLowerCase();
  return normalized ? fnv1aHash(normalized) : 'rel';
}

function normalizeRef(ref: string): string {
  return (ref || '').trim().toLowerCase();
}

export function buildPostListCacheKey(
  baseUrl: string,
  pageNumber: number,
  pageSize: number,
  token?: string | null,
): string {
  return `list:${getBaseScope(baseUrl)}:${getAuthScope(token)}:${pageNumber}:${pageSize}`;
}

export function buildPostDetailCacheKey(
  baseUrl: string,
  slugOrId: string,
  token?: string | null,
): string {
  return `detail:${getBaseScope(baseUrl)}:${getAuthScope(token)}:${normalizeRef(slugOrId)}`;
}

function buildPersistListKey(
  baseUrl: string,
  pageNumber: number,
  pageSize: number,
  token?: string | null,
): string {
  return `list_${getBaseScope(baseUrl)}_${getAuthScope(token)}_${pageNumber}_${pageSize}`;
}

function buildPersistDetailKey(
  baseUrl: string,
  slugOrId: string,
  token?: string | null,
): string {
  return `detail_${getBaseScope(baseUrl)}_${getAuthScope(token)}_${fnv1aHash(normalizeRef(slugOrId))}`;
}

function touchLru<T>(map: Map<string, T>, key: string, value: T, maxSize: number): void {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) {
      break;
    }
    map.delete(oldestKey);
  }
}

function getDirectLocalStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors
  }
  try {
    const gStorage = (globalThis as unknown as { localStorage?: Storage }).localStorage;
    if (gStorage && typeof gStorage.getItem === 'function') {
      return gStorage;
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

function getNativeCacheBridge(): NativeBridgeCallLike | null {
  try {
    if (typeof NativeModules !== 'undefined' && NativeModules) {
      const nm = NativeModules as unknown as { bridge?: NativeBridgeCallLike };
      if (nm.bridge && typeof nm.bridge.call === 'function') {
        return nm.bridge;
      }
    }
  } catch {
    // Ignore when lexical NativeModules is unavailable
  }
  try {
    const gNm = (globalThis as unknown as { NativeModules?: { bridge?: NativeBridgeCallLike } })
      .NativeModules;
    if (gNm?.bridge && typeof gNm.bridge.call === 'function') {
      return gNm.bridge;
    }
  } catch {
    // Ignore
  }
  return null;
}

function readPersistedStringSync(storageKey: string): string | null {
  const storage = getDirectLocalStorage();
  if (!storage) {
    return null;
  }
  try {
    const raw = storage.getItem(`${LOCAL_STORAGE_PREFIX}${storageKey}`);
    return typeof raw === 'string' && raw.length > 0 ? raw : null;
  } catch {
    return null;
  }
}

export function writePersistedString(storageKey: string, value: string): void {
  if (!storageKey || value.length > MAX_PERSISTED_ITEM_CHARS) {
    return;
  }
  const storage = getDirectLocalStorage();
  if (storage) {
    try {
      storage.setItem(`${LOCAL_STORAGE_PREFIX}${storageKey}`, value);
      return;
    } catch {
      // Ignore quota errors
    }
  }
  const bridge = getNativeCacheBridge();
  if (bridge && typeof bridge.call === 'function') {
    try {
      bridge.call('cache.set', { key: storageKey, value }, () => {});
    } catch {
      // Ignore bridge cache errors
    }
  }
}

export function removePersistedString(storageKey: string): void {
  const storage = getDirectLocalStorage();
  if (storage) {
    try {
      storage.removeItem(`${LOCAL_STORAGE_PREFIX}${storageKey}`);
    } catch {
      // Ignore storage errors
    }
  }
  const bridge = getNativeCacheBridge();
  if (bridge && typeof bridge.call === 'function') {
    try {
      bridge.call('cache.remove', { key: storageKey }, () => {});
    } catch {
      // Ignore bridge cache errors
    }
  }
}

function clearPersistedStrings(): void {
  const storage = getDirectLocalStorage();
  if (storage) {
    try {
      const toDelete: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (k && k.startsWith(LOCAL_STORAGE_PREFIX)) {
          toDelete.push(k);
        }
      }
      for (const k of toDelete) {
        storage.removeItem(k);
      }
    } catch {
      // Ignore storage errors
    }
  }
  const bridge = getNativeCacheBridge();
  if (bridge && typeof bridge.call === 'function') {
    try {
      bridge.call('cache.clear', {}, () => {});
    } catch {
      // Ignore bridge cache errors
    }
  }
}

export function readPersistedStringAsync(storageKey: string): Promise<string | null> {
  const syncVal = readPersistedStringSync(storageKey);
  if (syncVal !== null) {
    return Promise.resolve(syncVal);
  }
  const bridge = getNativeCacheBridge();
  if (!bridge || typeof bridge.call !== 'function') {
    return Promise.resolve(null);
  }
  return new Promise<string | null>((resolve) => {
    let settled = false;
    const finish = (val: string | null) => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), 150);
    try {
      bridge.call?.('cache.get', { key: storageKey }, (res: unknown) => {
        clearTimeout(timer);
        if (typeof res === 'string' && res.length > 0) {
          finish(res);
          return;
        }
        if (res && typeof res === 'object') {
          const val = (res as { value?: unknown }).value;
          if (typeof val === 'string' && val.length > 0) {
            finish(val);
            return;
          }
        }
        finish(null);
      });
    } catch {
      clearTimeout(timer);
      finish(null);
    }
  });
}

function parsePersistedEnvelope<T>(raw: string | null, maxAgeMs: number): PersistedEnvelope<T> | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedEnvelope<T>>;
    if (
      !parsed ||
      parsed.v !== 1 ||
      typeof parsed.savedAt !== 'number' ||
      !Number.isFinite(parsed.savedAt) ||
      parsed.data === undefined ||
      parsed.data === null
    ) {
      return null;
    }
    const age = Date.now() - parsed.savedAt;
    if (age < 0 || age > maxAgeMs) {
      return null;
    }
    return parsed as PersistedEnvelope<T>;
  } catch {
    return null;
  }
}

function recordPersistedDetailKey(detailPersistKey: string): void {
  const storage = getDirectLocalStorage();
  if (!storage) {
    return;
  }
  try {
    const raw = readPersistedStringSync(DETAIL_INDEX_KEY);
    let keys: string[] = [];
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        keys = parsed.filter((k): k is string => typeof k === 'string' && k.length > 0);
      }
    }
    keys = keys.filter((k) => k !== detailPersistKey);
    keys.push(detailPersistKey);
    while (keys.length > MAX_PERSISTED_DETAILS) {
      const evicted = keys.shift();
      if (evicted) {
        removePersistedString(evicted);
      }
    }
    writePersistedString(DETAIL_INDEX_KEY, JSON.stringify(keys));
  } catch {
    // Non-fatal if index update fails
  }
}

export function readCachedPostList(
  baseUrl: string,
  pageNumber: number,
  pageSize: number,
  token?: string | null,
): CachedLookupResult<IPostList> | null {
  const key = buildPostListCacheKey(baseUrl, pageNumber, pageSize, token);
  const now = Date.now();
  const entry = listCache.get(key);
  if (entry) {
    const age = now - entry.savedAt;
    if (age <= POST_LIST_STALE_MS) {
      touchLru(listCache, key, entry, MAX_LIST_CACHE_ENTRIES);
      return {
        data: entry.data,
        isFresh: age <= POST_LIST_FRESH_MS,
        savedAt: entry.savedAt,
      };
    }
    listCache.delete(key);
  }

  // Synchronous cold-start fallback: check host-preloaded globalProps first (works identically
  // in both Lynx Main Thread and Background Thread Web Worker), then direct localStorage.
  if (pageNumber === 1) {
    const persistKey = buildPersistListKey(baseUrl, pageNumber, pageSize, token);
    const preloaded = readGlobalPropsPreloadedPostList();
    if (preloaded && preloaded.persistKey === persistKey) {
      const preloadToken = `${preloaded.persistKey}:${preloaded.savedAt}`;
      const age = now - preloaded.savedAt;
      if (!invalidatedPreloadTokens.has(preloadToken) && age >= 0 && age <= POST_LIST_STALE_MS) {
        const hydrated: CacheEntry<IPostList> = {
          data: preloaded.data,
          savedAt: preloaded.savedAt,
        };
        touchLru(listCache, key, hydrated, MAX_LIST_CACHE_ENTRIES);
        return {
          data: preloaded.data,
          isFresh: age <= POST_LIST_FRESH_MS,
          savedAt: preloaded.savedAt,
        };
      }
    }

    const envelope = parsePersistedEnvelope<IPostList>(
      readPersistedStringSync(persistKey),
      POST_LIST_STALE_MS,
    );
    if (envelope && Array.isArray(envelope.data?.posts)) {
      const hydrated: CacheEntry<IPostList> = {
        data: envelope.data,
        savedAt: envelope.savedAt,
      };
      touchLru(listCache, key, hydrated, MAX_LIST_CACHE_ENTRIES);
      return {
        data: envelope.data,
        isFresh: now - envelope.savedAt <= POST_LIST_FRESH_MS,
        savedAt: envelope.savedAt,
      };
    }
  }

  return null;
}

export async function hydratePostListFromStorage(
  baseUrl: string,
  pageNumber: number,
  pageSize: number,
  token?: string | null,
): Promise<CachedLookupResult<IPostList> | null> {
  const existing = readCachedPostList(baseUrl, pageNumber, pageSize, token);
  if (existing) {
    return existing;
  }
  if (pageNumber !== 1) {
    return null;
  }
  const persistKey = buildPersistListKey(baseUrl, pageNumber, pageSize, token);
  const raw = await readPersistedStringAsync(persistKey);
  const envelope = parsePersistedEnvelope<IPostList>(raw, POST_LIST_STALE_MS);
  if (!envelope || !Array.isArray(envelope.data?.posts)) {
    return null;
  }
  const key = buildPostListCacheKey(baseUrl, pageNumber, pageSize, token);
  if (!listCache.has(key)) {
    touchLru(
      listCache,
      key,
      { data: envelope.data, savedAt: envelope.savedAt },
      MAX_LIST_CACHE_ENTRIES,
    );
  }
  return {
    data: envelope.data,
    isFresh: Date.now() - envelope.savedAt <= POST_LIST_FRESH_MS,
    savedAt: envelope.savedAt,
  };
}

export function readCachedRecentPosts(
  baseUrl: string,
  limit = 3,
  token?: string | null,
): { posts: IPostItem[]; isFresh: boolean } | null {
  const prefix = `list:${getBaseScope(baseUrl)}:${getAuthScope(token)}:1:`;
  const now = Date.now();
  let best: { posts: IPostItem[]; isFresh: boolean; savedAt: number } | null = null;

  for (const [key, entry] of listCache.entries()) {
    if (!key.startsWith(prefix)) {
      continue;
    }
    const pageSize = Number.parseInt(key.slice(prefix.length), 10);
    if (!Number.isFinite(pageSize) || pageSize < limit) {
      continue;
    }
    const age = now - entry.savedAt;
    if (age > POST_LIST_STALE_MS) {
      continue;
    }
    if (!best || entry.savedAt > best.savedAt) {
      best = {
        posts: entry.data.posts.slice(0, limit),
        isFresh: age <= POST_LIST_FRESH_MS,
        savedAt: entry.savedAt,
      };
    }
  }

  return best ? { posts: best.posts, isFresh: best.isFresh } : null;
}

export function writeCachedPostList(
  baseUrl: string,
  pageNumber: number,
  pageSize: number,
  token: string | null | undefined,
  data: IPostList,
): void {
  const now = Date.now();
  const key = buildPostListCacheKey(baseUrl, pageNumber, pageSize, token);
  touchLru(listCache, key, { data, savedAt: now }, MAX_LIST_CACHE_ENTRIES);

  // Persist page 1 snapshot for instant cold-start / reload rendering
  if (pageNumber === 1) {
    const persistKey = buildPersistListKey(baseUrl, pageNumber, pageSize, token);
    const slimPosts: IPostItem[] = data.posts.map((post) => ({
      ...post,
      // Keep persisted list lightweight by omitting large HTML bodies from list snapshot
      content: '',
    }));
    const envelope: PersistedEnvelope<IPostList> = {
      v: 1,
      savedAt: now,
      data: {
        ...data,
        posts: slimPosts,
      },
    };
    try {
      writePersistedString(persistKey, JSON.stringify(envelope));
    } catch {
      // Ignore serialization failures
    }
  }
}

function collectPostRefs(post: IPostItem, requestedRef?: string): string[] {
  const seen = new Set<string>();
  const refs: string[] = [];
  for (const candidate of [requestedRef, post.slug, post.id, post._id]) {
    if (typeof candidate === 'string') {
      const norm = normalizeRef(candidate);
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        refs.push(norm);
      }
    }
  }
  return refs;
}

export function readCachedPostDetail(
  baseUrl: string,
  slugOrId: string,
  token?: string | null,
): CachedLookupResult<IPostItem> | null {
  const norm = normalizeRef(slugOrId);
  if (!norm) {
    return null;
  }
  const key = buildPostDetailCacheKey(baseUrl, norm, token);
  const now = Date.now();
  const entry = detailCache.get(key);
  if (entry) {
    const age = now - entry.savedAt;
    if (age <= POST_DETAIL_STALE_MS) {
      touchLru(detailCache, key, entry, MAX_DETAIL_CACHE_ENTRIES);
      return {
        data: entry.data,
        isFresh: age <= POST_DETAIL_FRESH_MS,
        savedAt: entry.savedAt,
      };
    }
    detailCache.delete(key);
  }

  // Synchronous localStorage lookup when available
  const persistKey = buildPersistDetailKey(baseUrl, norm, token);
  const envelope = parsePersistedEnvelope<IPostItem>(
    readPersistedStringSync(persistKey),
    POST_DETAIL_STALE_MS,
  );
  if (envelope && envelope.data && typeof envelope.data.title === 'string') {
    touchLru(
      detailCache,
      key,
      { data: envelope.data, savedAt: envelope.savedAt, hasFullBody: true },
      MAX_DETAIL_CACHE_ENTRIES,
    );
    return {
      data: envelope.data,
      isFresh: now - envelope.savedAt <= POST_DETAIL_FRESH_MS,
      savedAt: envelope.savedAt,
    };
  }

  return null;
}

export async function hydratePostDetailFromStorage(
  baseUrl: string,
  slugOrId: string,
  token?: string | null,
): Promise<CachedLookupResult<IPostItem> | null> {
  const existing = readCachedPostDetail(baseUrl, slugOrId, token);
  if (existing) {
    return existing;
  }
  const norm = normalizeRef(slugOrId);
  if (!norm) {
    return null;
  }
  const persistKey = buildPersistDetailKey(baseUrl, norm, token);
  const raw = await readPersistedStringAsync(persistKey);
  const envelope = parsePersistedEnvelope<IPostItem>(raw, POST_DETAIL_STALE_MS);
  if (!envelope || !envelope.data || typeof envelope.data.title !== 'string') {
    return null;
  }
  const key = buildPostDetailCacheKey(baseUrl, norm, token);
  if (!detailCache.has(key)) {
    touchLru(
      detailCache,
      key,
      { data: envelope.data, savedAt: envelope.savedAt, hasFullBody: true },
      MAX_DETAIL_CACHE_ENTRIES,
    );
  }
  return {
    data: envelope.data,
    isFresh: Date.now() - envelope.savedAt <= POST_DETAIL_FRESH_MS,
    savedAt: envelope.savedAt,
  };
}

export function writeCachedPostDetail(
  baseUrl: string,
  requestedRef: string,
  token: string | null | undefined,
  post: IPostItem,
): void {
  const now = Date.now();
  const refs = collectPostRefs(post, requestedRef);
  for (const ref of refs) {
    const key = buildPostDetailCacheKey(baseUrl, ref, token);
    touchLru(
      detailCache,
      key,
      { data: post, savedAt: now, hasFullBody: true },
      MAX_DETAIL_CACHE_ENTRIES,
    );
  }

  const canonicalRef = normalizeRef(post.slug || requestedRef || post.id || post._id);
  const normRequested = normalizeRef(requestedRef);
  if (normRequested && canonicalRef && normRequested !== canonicalRef) {
    removePersistedString(buildPersistDetailKey(baseUrl, normRequested, token));
  }
  if (canonicalRef) {
    const persistKey = buildPersistDetailKey(baseUrl, canonicalRef, token);
    const envelope: PersistedEnvelope<IPostItem> = {
      v: 1,
      savedAt: now,
      data: post,
    };
    try {
      const serialized = JSON.stringify(envelope);
      if (serialized.length <= MAX_PERSISTED_ITEM_CHARS) {
        writePersistedString(persistKey, serialized);
        recordPersistedDetailKey(persistKey);
      }
    } catch {
      // Ignore serialization failures
    }
  }
}

export function runSingleflightPostList(
  key: string,
  loader: () => Promise<IPostList>,
): Promise<IPostList> {
  const existing = inFlightLists.get(key);
  if (existing) {
    return existing;
  }
  const promise = loader().finally(() => {
    if (inFlightLists.get(key) === promise) {
      inFlightLists.delete(key);
    }
  });
  inFlightLists.set(key, promise);
  return promise;
}

export function runSingleflightPostDetail(
  key: string,
  loader: () => Promise<IPostItem>,
): Promise<IPostItem> {
  const existing = inFlightDetails.get(key);
  if (existing) {
    return existing;
  }
  const promise = loader().finally(() => {
    if (inFlightDetails.get(key) === promise) {
      inFlightDetails.delete(key);
    }
  });
  inFlightDetails.set(key, promise);
  return promise;
}

export function invalidatePostListCache(): void {
  const preloaded = readGlobalPropsPreloadedPostList();
  if (preloaded) {
    invalidatedPreloadTokens.add(`${preloaded.persistKey}:${preloaded.savedAt}`);
  }
  listCache.clear();
  inFlightLists.clear();
  const storage = getDirectLocalStorage();
  if (storage) {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (k && k.startsWith(`${LOCAL_STORAGE_PREFIX}list_`)) {
          toRemove.push(k);
        }
      }
      for (const k of toRemove) {
        storage.removeItem(k);
      }
    } catch {
      // Ignore storage errors
    }
    return;
  }
  const bridge = getNativeCacheBridge();
  if (bridge && typeof bridge.call === 'function') {
    try {
      bridge.call('cache.clear', { prefix: 'list_' }, () => {});
    } catch {
      // Ignore bridge cache errors
    }
  }
}

export type PostCacheRefInput = string | readonly (string | null | undefined)[];

function collectNormalizedRefs(input?: PostCacheRefInput): string[] {
  if (!input) {
    return [];
  }
  const rawList = typeof input === 'string' ? [input] : input;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of rawList) {
    if (typeof item === 'string') {
      const norm = normalizeRef(item);
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        out.push(norm);
      }
    }
  }
  return out;
}

function extractCacheKeyRef(cacheKey: string): string {
  const lastColon = cacheKey.lastIndexOf(':');
  return lastColon >= 0 ? cacheKey.slice(lastColon + 1) : '';
}

function prunePersistedDetailIndex(removedPersistKeys: Set<string>): void {
  if (removedPersistKeys.size === 0) {
    return;
  }
  const storage = getDirectLocalStorage();
  if (!storage) {
    return;
  }
  try {
    const raw = readPersistedStringSync(DETAIL_INDEX_KEY);
    if (!raw) {
      return;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return;
    }
    const remaining = parsed.filter(
      (k): k is string =>
        typeof k === 'string' && k.length > 0 && !removedPersistKeys.has(k),
    );
    if (remaining.length !== parsed.length) {
      writePersistedString(DETAIL_INDEX_KEY, JSON.stringify(remaining));
    }
  } catch {
    // Non-fatal if index pruning fails
  }
}

export function invalidatePostDetailCache(idOrSlug?: PostCacheRefInput): void {
  if (idOrSlug === undefined) {
    detailCache.clear();
    inFlightDetails.clear();
    const storage = getDirectLocalStorage();
    if (storage) {
      try {
        const toRemove: string[] = [];
        for (let i = 0; i < storage.length; i += 1) {
          const k = storage.key(i);
          if (
            k &&
            (k.startsWith(`${LOCAL_STORAGE_PREFIX}detail_`) ||
              k === `${LOCAL_STORAGE_PREFIX}${DETAIL_INDEX_KEY}`)
          ) {
            toRemove.push(k);
          }
        }
        for (const k of toRemove) {
          storage.removeItem(k);
        }
      } catch {
        // Ignore storage errors
      }
    } else {
      getNativeCacheBridge()?.call?.('cache.clear', { prefix: 'detail_' }, () => {});
    }
    return;
  }
  const initialRefs = collectNormalizedRefs(idOrSlug);
  if (initialRefs.length === 0) {
    return;
  }
  const refsToPurge = new Set<string>(initialRefs);
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const [key, entry] of detailCache.entries()) {
      const post = entry.data;
      const keyRef = extractCacheKeyRef(key);
      const matches =
        (keyRef && refsToPurge.has(keyRef)) ||
        refsToPurge.has(normalizeRef(post.slug)) ||
        refsToPurge.has(normalizeRef(post.id)) ||
        refsToPurge.has(normalizeRef(post._id));
      if (matches) {
        if (keyRef && !refsToPurge.has(keyRef)) {
          refsToPurge.add(keyRef);
          expanded = true;
        }
        for (const r of collectPostRefs(post)) {
          if (!refsToPurge.has(r)) {
            refsToPurge.add(r);
            expanded = true;
          }
        }
        detailCache.delete(key);
      }
    }
  }
  for (const key of Array.from(inFlightDetails.keys())) {
    const keyRef = extractCacheKeyRef(key);
    if (keyRef && refsToPurge.has(keyRef)) {
      inFlightDetails.delete(key);
    }
  }
  const storage = getDirectLocalStorage();
  if (storage) {
    try {
      const hashes = Array.from(refsToPurge).map((r) => `_${fnv1aHash(r)}`);
      const toRemove: string[] = [];
      const removedPersistKeys = new Set<string>();
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (
          k &&
          k.startsWith(`${LOCAL_STORAGE_PREFIX}detail_`) &&
          hashes.some((suffix) => k.endsWith(suffix))
        ) {
          toRemove.push(k);
          removedPersistKeys.add(k.slice(LOCAL_STORAGE_PREFIX.length));
        }
      }
      for (const k of toRemove) {
        storage.removeItem(k);
      }
      prunePersistedDetailIndex(removedPersistKeys);
    } catch {
      // Ignore storage errors
    }
  } else {
    getNativeCacheBridge()?.call?.('cache.clear', { prefix: 'detail_' }, () => {});
  }
}

export function clearAllPostCaches(clearPersistent = false): void {
  if (clearPersistent) {
    const preloaded = readGlobalPropsPreloadedPostList();
    if (preloaded) {
      invalidatedPreloadTokens.add(`${preloaded.persistKey}:${preloaded.savedAt}`);
    }
  }
  listCache.clear();
  detailCache.clear();
  inFlightLists.clear();
  inFlightDetails.clear();
  if (clearPersistent) {
    clearPersistedStrings();
  }
}
