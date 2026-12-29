import { getNativeModulesRuntime } from '../api/client';

const memoryStore = new Map<string, string>();
const localBackedKeys = new Set<string>();
const hydrationPromises = new Map<string, Promise<string | null>>();
const hydrationListeners = new Map<string, Set<(value: string | null) => void>>();

function unwrapBridgeStorageResult(raw: unknown): { ok: boolean; value: string | null } | null {
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (typeof first === 'string') {
    return { ok: true, value: first };
  }
  if (!first || typeof first !== 'object') {
    return null;
  }
  const rec = first as Record<string, unknown>;
  const ok = rec.ok !== false;
  if (typeof rec.value === 'string') {
    return { ok, value: rec.value };
  }
  if (rec.value === null || rec.value === undefined) {
    return { ok, value: null };
  }
  return { ok, value: String(rec.value) };
}

function readLocalStorageFallback(key: string): string | null {
  'background only';
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // Ignore storage unavailability in Web Worker / restricted runtimes
  }
  return null;
}

function writeLocalStorageFallback(key: string, value: string): void {
  'background only';
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage quota or Web Worker unavailability
  }
}

function removeLocalStorageFallback(key: string): void {
  'background only';
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage unavailability
  }
}

function notifyHydrationListeners(key: string, value: string | null): void {
  'background only';
  const listeners = hydrationListeners.get(key);
  if (!listeners || listeners.size === 0) {
    return;
  }
  for (const listener of listeners) {
    try {
      listener(value);
    } catch {
      // Ignore listener errors
    }
  }
}

export function getNativeStorageItem(key: string, legacyLocalKey?: string): string | null {
  'background only';
  const hasLocal = typeof window !== 'undefined' && Boolean(window.localStorage);
  if (hasLocal && localBackedKeys.has(key)) {
    const liveLocal = readLocalStorageFallback(key);
    const liveLegacy =
      liveLocal === null && legacyLocalKey && legacyLocalKey !== key
        ? readLocalStorageFallback(legacyLocalKey)
        : null;
    if (liveLocal === null && liveLegacy === null) {
      memoryStore.delete(key);
      localBackedKeys.delete(key);
      hydrationPromises.delete(key);
      return null;
    }
    const resolved = liveLocal ?? liveLegacy;
    if (resolved !== null) {
      memoryStore.set(key, resolved);
      return resolved;
    }
  }
  if (memoryStore.has(key)) {
    return memoryStore.get(key) ?? null;
  }
  const fromLocal = readLocalStorageFallback(key);
  if (fromLocal !== null) {
    memoryStore.set(key, fromLocal);
    localBackedKeys.add(key);
    return fromLocal;
  }
  if (legacyLocalKey && legacyLocalKey !== key) {
    const fromLegacy = readLocalStorageFallback(legacyLocalKey);
    if (fromLegacy !== null) {
      memoryStore.set(key, fromLegacy);
      localBackedKeys.add(key);
      return fromLegacy;
    }
  }
  return null;
}

export function setNativeStorageItem(
  key: string,
  value: string,
  legacyLocalKey?: string,
): void {
  'background only';
  memoryStore.set(key, value);
  hydrationPromises.delete(key);
  if (typeof window !== 'undefined' && window.localStorage) {
    localBackedKeys.add(key);
  }
  writeLocalStorageFallback(key, value);
  if (legacyLocalKey && legacyLocalKey !== key) {
    writeLocalStorageFallback(legacyLocalKey, value);
  }
  try {
    const bridge = getNativeModulesRuntime()?.bridge;
    if (bridge && typeof bridge.call === 'function') {
      bridge.call('storage.set', { key, value }, () => {});
    }
  } catch {
    // Ignore bridge unavailability
  }
}

export function removeNativeStorageItem(key: string, legacyLocalKey?: string): void {
  'background only';
  memoryStore.delete(key);
  localBackedKeys.delete(key);
  hydrationPromises.delete(key);
  removeLocalStorageFallback(key);
  if (legacyLocalKey && legacyLocalKey !== key) {
    removeLocalStorageFallback(legacyLocalKey);
  }
  try {
    const bridge = getNativeModulesRuntime()?.bridge;
    if (bridge && typeof bridge.call === 'function') {
      bridge.call('storage.remove', { key }, () => {});
    }
  } catch {
    // Ignore bridge unavailability
  }
}

export function hydrateNativeStorageKey(
  key: string,
  legacyLocalKey?: string,
): Promise<string | null> {
  'background only';
  const hasLocal = typeof window !== 'undefined' && Boolean(window.localStorage);
  if (hasLocal && localBackedKeys.has(key)) {
    const liveLocal = readLocalStorageFallback(key);
    const liveLegacy =
      liveLocal === null && legacyLocalKey && legacyLocalKey !== key
        ? readLocalStorageFallback(legacyLocalKey)
        : null;
    if (liveLocal === null && liveLegacy === null) {
      memoryStore.delete(key);
      localBackedKeys.delete(key);
      hydrationPromises.delete(key);
    }
  }
  const existing = hydrationPromises.get(key);
  if (existing) {
    return existing;
  }

  const promise = new Promise<string | null>((resolve) => {
    const finish = (value: string | null) => {
      if (value !== null) {
        memoryStore.set(key, value);
      }
      notifyHydrationListeners(key, value);
      resolve(value);
    };

    try {
      const bridge = getNativeModulesRuntime()?.bridge;
      if (bridge && typeof bridge.call === 'function') {
        let settled = false;
        const done = (val: string | null) => {
          if (settled) {
            return;
          }
          settled = true;
          clearTimeout(timer);
          if (val !== null) {
            finish(val);
            return;
          }
          const fallback = getNativeStorageItem(key, legacyLocalKey);
          finish(fallback);
        };

        const timer = setTimeout(() => {
          done(null);
        }, 1200);

        bridge.call('storage.get', { key }, (raw: unknown) => {
          const parsed = unwrapBridgeStorageResult(raw);
          done(parsed && parsed.ok ? parsed.value : null);
        });
        return;
      }
    } catch {
      // Fall through to local fallback
    }

    finish(getNativeStorageItem(key, legacyLocalKey));
  });

  hydrationPromises.set(key, promise);
  return promise;
}

export function subscribeNativeStorageHydration(
  key: string,
  listener: (value: string | null) => void,
): () => void {
  'background only';
  let set = hydrationListeners.get(key);
  if (!set) {
    set = new Set();
    hydrationListeners.set(key, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set && set.size === 0) {
      hydrationListeners.delete(key);
    }
  };
}

export function resetNativeStorageForTest(keys?: readonly string[]): void {
  if (keys && keys.length > 0) {
    for (const key of keys) {
      memoryStore.delete(key);
      localBackedKeys.delete(key);
      hydrationPromises.delete(key);
      removeLocalStorageFallback(key);
    }
    return;
  }
  memoryStore.clear();
  localBackedKeys.clear();
  hydrationPromises.clear();
  hydrationListeners.clear();
}
