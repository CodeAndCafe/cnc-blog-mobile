import { clearAllPostCaches } from './postCache';

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;
export type EventSourceCtor = new (url: string) => EventSource;

export const DEFAULT_PRODUCTION_API_URL = 'https://api.codeandcafe.com';

export const API_ENDPOINTS = {
  HEALTH: '/health',
  ABOUT: '/api/about',
  POSTS: '/api/posts',
  CATEGORIES: '/api/categories',
  COMMENTS: '/api/comments',
  NOTIFICATIONS: '/api/notifications',
  CHAT: '/api/chat',
  MINIGAMES: '/api/minigames',
  CREATE_USER: '/api/users',
  LOGIN: '/api/users/login',
  FORGOT_PASSWORD: '/api/auth/forgot-password',
  VERIFY_EMAIL: '/api/auth/verify-email',
  RESEND_VERIFICATION: '/api/auth/resend-verification',
  PROFILE: '/api/users/profile',
  ME_CV: '/api/me/cv',
  ME_POSTS: '/api/me/posts',
  PUBLIC_CV: '/api/cv',
  INTERVIEWS: '/api/interviews',
  UPLOAD_IMAGE: '/api/upload/images',
  AUTH_LOGOUT: '/auth/logout',
  AUTH_RAUTHY: '/auth/rauthy',
} as const;

export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
export const SSE_ERROR_FALLBACK_THRESHOLD = 3;
export const EVENT_SOURCE_OPEN = 1;
export const EVENT_SOURCE_CLOSED = 2;
export const COMMENT_POLL_INTERVAL_MS = 15_000;
export const NOTIFICATION_POLL_INTERVAL_MS = 30_000;
export const CHAT_POLL_INTERVAL_MS = 6_000;
export const CHAT_SSE_RECONNECT_BASE_MS = 1_500;
export const CHAT_SSE_RECONNECT_MAX_MS = 20_000;

export const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/g;
export const SAFE_HTTP_URL_REGEX = /^https?:\/\/[^/\s\\]+/i;
const SAFE_RASTER_DATA_URI_REGEX =
  /^data:image\/(?:png|jpeg|jpg|gif|webp|avif|bmp);base64,[a-z0-9+/=\s]+$/i;

export class ApiError extends Error {
  status: number;
  code?: string;
  requiresVerification?: boolean;
  email?: string;
  retryAfterMs?: number;
  details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
    if (details && typeof details === 'object') {
      const rec = details as {
        code?: unknown;
        error?: unknown;
        requiresVerification?: unknown;
        email?: unknown;
        retryAfterMs?: unknown;
      };
      const maybeCode = rec.code ?? rec.error;
      if (typeof maybeCode === 'string' && maybeCode.trim().length > 0) {
        this.code = maybeCode.trim();
      }
      if (typeof rec.requiresVerification === 'boolean') {
        this.requiresVerification = rec.requiresVerification;
      }
      if (typeof rec.email === 'string' && rec.email.trim().length > 0) {
        this.email = rec.email.trim();
      }
      if (
        typeof rec.retryAfterMs === 'number' &&
        Number.isFinite(rec.retryAfterMs) &&
        rec.retryAfterMs > 0
      ) {
        this.retryAfterMs = rec.retryAfterMs;
      }
    }
  }
}

let customBaseUrl: string | null = null;
let currentAuthToken: string | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

function readEnvApiUrl(): string | undefined {
  try {
    // Access import.meta.env.PUBLIC_API_URL directly (no optional chaining) so
    // Rspack DefinePlugin statically replaces it in both web and lynx bundles.
    const publicApiUrl = import.meta.env.PUBLIC_API_URL;
    if (typeof publicApiUrl === 'string' && publicApiUrl.trim().length > 0) {
      return publicApiUrl.trim();
    }
  } catch {
    // ignore in non-bundler environments
  }
  try {
    if (typeof process !== 'undefined' && process.env) {
      const nodeUrl = process.env.PUBLIC_API_URL;
      if (typeof nodeUrl === 'string' && nodeUrl.trim().length > 0) {
        return nodeUrl.trim();
      }
    }
  } catch {
    // ignore in Lynx runtime without process
  }
  return undefined;
}

export interface LynxRuntimeLike {
  __globalProps?: Record<string, unknown>;
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  EventSource?: unknown;
  getJSModule?: (name: string) => unknown;
  GlobalEventEmitter?: unknown;
}

export interface NativeModulesRuntimeLike {
  bridge?: {
    call?: (
      name: string,
      data: Record<string, unknown>,
      callback?: (...args: unknown[]) => void,
    ) => void;
    on?: (name: string, callback: (...args: unknown[]) => void) => void;
  };
  [key: string]: unknown;
}

export interface SystemInfoRuntimeLike {
  platform?: string;
}

export function getLynxRuntime(): LynxRuntimeLike | undefined {
  try {
    // @lynx-js/web-core injects `lynx` as a lexical closure parameter inside new Function(...),
    // NOT on globalThis. Check the lexical binding first, then fall back to globalThis (Vitest/jsdom).
    if (typeof lynx !== 'undefined' && lynx) {
      return lynx as unknown as LynxRuntimeLike;
    }
  } catch {
    // ignore in runtimes where accessing lexical lynx throws
  }
  try {
    const gLynx = (globalThis as unknown as { lynx?: LynxRuntimeLike }).lynx;
    if (gLynx) {
      return gLynx;
    }
  } catch {
    // ignore
  }
  return undefined;
}

export function getNativeModulesRuntime(): NativeModulesRuntimeLike | undefined {
  try {
    // @lynx-js/web-core injects `NativeModules` as a lexical closure parameter inside new Function(...),
    // NOT on globalThis. Check the lexical binding first, then fall back to globalThis (Vitest/jsdom).
    if (typeof NativeModules !== 'undefined' && NativeModules) {
      return NativeModules as unknown as NativeModulesRuntimeLike;
    }
  } catch {
    // ignore in runtimes where accessing lexical NativeModules throws
  }
  try {
    const gNm = (globalThis as unknown as { NativeModules?: NativeModulesRuntimeLike })
      .NativeModules;
    if (gNm) {
      return gNm;
    }
  } catch {
    // ignore
  }
  return undefined;
}

export function getSystemInfoRuntime(): SystemInfoRuntimeLike | undefined {
  try {
    if (typeof SystemInfo !== 'undefined' && SystemInfo) {
      return SystemInfo as unknown as SystemInfoRuntimeLike;
    }
  } catch {
    // ignore
  }
  try {
    const gSys = (globalThis as unknown as { SystemInfo?: SystemInfoRuntimeLike }).SystemInfo;
    if (gSys) {
      return gSys;
    }
  } catch {
    // ignore
  }
  return undefined;
}

function readGlobalPropsApiUrl(): string | undefined {
  try {
    const propUrl = getLynxRuntime()?.__globalProps?.apiBaseUrl;
    if (typeof propUrl === 'string' && propUrl.trim().length > 0) {
      return propUrl.trim();
    }
  } catch {
    // ignore
  }
  return undefined;
}

function detectPlatform(): string {
  try {
    const p =
      getSystemInfoRuntime()?.platform ?? getLynxRuntime()?.__globalProps?.platform ?? '';
    return String(p).toLowerCase();
  } catch {
    return '';
  }
}

function isWebHttpRuntime(): boolean {
  try {
    const loc =
      typeof window !== 'undefined' && window.location
        ? window.location
        : (
            globalThis as unknown as {
              location?: { protocol?: string; hostname?: string; origin?: string };
            }
          ).location;
    if (!loc) {
      return false;
    }
    const hostname = typeof loc.hostname === 'string' ? loc.hostname.toLowerCase() : '';
    if (hostname !== 'localhost' && hostname !== '127.0.0.1') {
      return false;
    }
    const protocol = typeof loc.protocol === 'string' ? loc.protocol.toLowerCase() : '';
    const origin = typeof loc.origin === 'string' ? loc.origin.toLowerCase() : '';
    return (
      protocol === 'http:' ||
      protocol === 'https:' ||
      origin.startsWith('http://') ||
      origin.startsWith('https://')
    );
  } catch {
    return false;
  }
}

export function setApiBaseUrl(url: string | null): void {
  const next = url === null ? null : url.replace(/\/+$/, '');
  if (next === null) {
    clearAllPostCaches(true);
  } else if (customBaseUrl !== null && customBaseUrl !== next) {
    clearAllPostCaches(false);
  }
  customBaseUrl = next;
}

export function getApiBaseUrl(): string {
  if (customBaseUrl !== null) {
    return customBaseUrl;
  }
  const configuredUrl = readGlobalPropsApiUrl() ?? readEnvApiUrl();
  if (configuredUrl) {
    return configuredUrl.replace(/\/+$/, '');
  }
  // Check import.meta.env.PROD directly so Rspack statically eliminates dev localhost
  // fallbacks from production release bundles.
  if (import.meta.env.PROD) {
    return DEFAULT_PRODUCTION_API_URL;
  }
  if (isWebHttpRuntime()) {
    return '';
  }
  if (detectPlatform() === 'android') {
    return 'http://10.0.2.2:3001';
  }
  return 'http://localhost:3001';
}

export function getEffectiveApiBaseUrl(): string {
  const base = getApiBaseUrl();
  if (base) {
    return base;
  }
  if (import.meta.env.PROD) {
    return DEFAULT_PRODUCTION_API_URL;
  }
  try {
    const loc =
      typeof window !== 'undefined' && window.location
        ? window.location
        : (globalThis as unknown as { location?: { origin?: string } }).location;
    if (typeof loc?.origin === 'string' && /^https?:\/\//i.test(loc.origin)) {
      return loc.origin.replace(/\/+$/, '');
    }
  } catch {
    // ignore
  }
  return DEFAULT_PRODUCTION_API_URL;
}

export function setAuthToken(token: string | null): void {
  currentAuthToken = token;
}

export function getAuthToken(): string | null {
  return currentAuthToken;
}

export function setOnUnauthorized(handler: (() => void) | null): void {
  onUnauthorizedHandler = handler;
}

export function clearOnUnauthorized(handler: () => void): void {
  if (onUnauthorizedHandler === handler) {
    onUnauthorizedHandler = null;
  }
}

export function invokeOnUnauthorized(): void {
  onUnauthorizedHandler?.();
}

export function isDangerousMediaScheme(cleaned: string): boolean {
  if (cleaned.startsWith('//') || cleaned.startsWith('/\\') || cleaned.startsWith('\\')) {
    return true;
  }
  const lowerCompact = cleaned.replace(/\s+/g, '').toLowerCase();
  return (
    lowerCompact.startsWith('javascript:') ||
    lowerCompact.startsWith('vbscript:') ||
    lowerCompact.startsWith('file:') ||
    lowerCompact.startsWith('blob:') ||
    lowerCompact.startsWith('data:text/html') ||
    lowerCompact.startsWith('data:image/svg+xml')
  );
}

export function resolveMediaUrl(raw?: string | null): string {
  if (typeof raw !== 'string') {
    return '';
  }
  const cleaned = raw.replace(CONTROL_CHAR_REGEX, '').trim();
  if (!cleaned) {
    return '';
  }

  // Reject protocol-relative, backslash-prefixed, and dangerous schemes
  if (isDangerousMediaScheme(cleaned)) {
    return '';
  }

  // Allow http:// and https:// URLs with a valid host segment
  if (SAFE_HTTP_URL_REGEX.test(cleaned)) {
    return cleaned;
  }

  // Allow safe raster data URIs (e.g., bundled base64 PNGs)
  if (SAFE_RASTER_DATA_URI_REGEX.test(cleaned)) {
    return cleaned;
  }

  // Allow single-leading-slash relative API media paths (e.g., /images/...)
  if (cleaned.startsWith('/')) {
    const base = getApiBaseUrl();
    return base ? `${base}${cleaned}` : cleaned;
  }

  return '';
}



export function resolveFetch(): FetchFn {
  'background only';
  if (typeof globalThis.fetch === 'function') {
    return (input, init) => globalThis.fetch(input, init);
  }
  const lynxObj = getLynxRuntime();
  const lynxFetch = lynxObj?.fetch;
  if (lynxObj && typeof lynxFetch === 'function') {
    return (input, init) => lynxFetch.call(lynxObj, input, init);
  }
  throw new ApiError(0, 'Network fetch API is unavailable in this runtime');
}


export function resolveEventSource(): EventSourceCtor | null {
  'background only';
  if (typeof globalThis.EventSource === 'function') {
    return globalThis.EventSource as unknown as EventSourceCtor;
  }
  const lynxEs = getLynxRuntime()?.EventSource;
  if (typeof lynxEs === 'function') {
    return lynxEs as EventSourceCtor;
  }
  return null;
}

export function isEventSourceClosed(source: EventSource | null): boolean {
  'background only';
  if (!source) {
    return false;
  }
  const closedState =
    typeof (source as unknown as { CLOSED?: unknown }).CLOSED === 'number'
      ? (source as unknown as { CLOSED: number }).CLOSED
      : typeof globalThis.EventSource?.CLOSED === 'number'
        ? globalThis.EventSource.CLOSED
        : EVENT_SOURCE_CLOSED;
  return source.readyState === closedState;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  token?: string | null;
  headers?: Record<string, string>;
  timeoutMs?: number;
  cache?: RequestCache;
  keepalive?: boolean;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  'background only';
  const {
    method = 'GET',
    body,
    token,
    headers = {},
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
    cache,
    keepalive,
  } = options;
  const url = `${getApiBaseUrl()}${path}`;
  const effectiveToken = token !== undefined ? token : currentAuthToken;

  const finalHeaders: Record<string, string> = {
    Accept: 'application/json',
    ...headers,
  };

  if (body !== undefined) {
    finalHeaders['Content-Type'] = 'application/json';
  }

  if (effectiveToken) {
    finalHeaders.Authorization = `Bearer ${effectiveToken}`;
  }

  const fetchFn = resolveFetch();
  let controller: AbortController | null = null;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let abortReject: ((reason: Error) => void) | null = null;
  const abortPromise =
    timeoutMs > 0
      ? new Promise<never>((_, reject) => {
          abortReject = reject;
        })
      : null;
  if (abortPromise) {
    // Prevent unhandled rejection if timeout races with settled fetch/text promises
    abortPromise.catch(() => {});
  }

  if (timeoutMs > 0) {
    if (typeof AbortController !== 'undefined') {
      try {
        controller = new AbortController();
      } catch {
        controller = null;
      }
    }
    timeoutId = setTimeout(() => {
      try {
        controller?.abort();
      } catch {
        // ignore abort errors
      }
      const abortErr = new Error('Request timed out');
      abortErr.name = 'AbortError';
      abortReject?.(abortErr);
    }, timeoutMs);
  }

  let response: Response;
  let rawText: string;
  try {
    const init: RequestInit = {
      method,
      headers: finalHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    };
    if (cache) {
      init.cache = cache;
    }
    if (keepalive) {
      init.keepalive = true;
    }
    if (controller) {
      init.signal = controller.signal;
    }
    const fetchPromise = fetchFn(url, init);
    if (abortPromise) {
      fetchPromise.catch(() => {});
    }
    response = abortPromise
      ? await Promise.race([fetchPromise, abortPromise])
      : await fetchPromise;

    const textPromise = response.text();
    if (abortPromise) {
      textPromise.catch(() => {});
    }
    rawText = abortPromise ? await Promise.race([textPromise, abortPromise]) : await textPromise;
  } catch (err) {
    const isAbort =
      (err instanceof Error && err.name === 'AbortError') || Boolean(controller?.signal?.aborted);
    const msg = isAbort
      ? 'Request timed out'
      : err instanceof Error
        ? err.message
        : 'Network request failed';
    throw new ApiError(0, msg, err);
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
  }

  let parsed: unknown = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = rawText;
    }
  }

  if (!response.ok) {
    const normalizedPath = path.split('?')[0].toLowerCase();
    const isAuthCredentialEndpoint =
      normalizedPath === API_ENDPOINTS.LOGIN ||
      normalizedPath === API_ENDPOINTS.CREATE_USER ||
      normalizedPath === API_ENDPOINTS.VERIFY_EMAIL ||
      normalizedPath === API_ENDPOINTS.RESEND_VERIFICATION ||
      normalizedPath === API_ENDPOINTS.AUTH_LOGOUT;

    if (response.status === 401 && Boolean(effectiveToken) && !isAuthCredentialEndpoint) {
      try {
        onUnauthorizedHandler?.();
      } catch {
        // Never mask the ApiError if unauthorized handler throws
      }
    }

    const obj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    const errMsg =
      (typeof obj?.message === 'string' && obj.message) ||
      (typeof obj?.error === 'string' && obj.error) ||
      (typeof obj?.title === 'string' && obj.title) ||
      (typeof parsed === 'string' && parsed.trim()) ||
      `Request failed with status ${response.status}`;
    throw new ApiError(response.status, errMsg, parsed);
  }

  return parsed as T;
}

