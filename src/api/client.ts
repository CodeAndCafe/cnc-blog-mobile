import type {
  CallParticipantState,
  CallStatus,
  CallType,
  ChatAttachmentKind,
  ChatStreamPayload,
  CommentStreamPayload,
  FileDownloadRequest,
  FileDownloadResult,
  FilePickAndUploadRequest,
  FilePickAndUploadResult,
  ForwardPostPayload,
  ForwardPostResponse,
  IAboutResponse,
  IActiveCallsResponse,
  ICallConfigResponse,
  ICallInitiator,
  ICallMutationResponse,
  ICallParticipant,
  ICallTokenResponse,
  IChatAttachment,
  IChatCall,
  IChatConversation,
  IChatConversationResponse,
  IChatConversationsResponse,
  IChatMessage,
  IChatMessagesResponse,
  IChatParticipant,
  IChatPresenceHeartbeatResponse,
  IChatPresenceMapResponse,
  IChatReactionSummary,
  IChatReactionToggleResponse,
  IChatReadResponse,
  IChatReplyAttachmentPreview,
  IChatReplyPreview,
  IChatSticker,
  IChatStickerCatalogResponse,
  IChatStickerPack,
  IChatUserDirectory,
  IChatUserPresence,
  IChatUsersResponse,
  ICommentDeleteResponse,
  ICommentItem,
  ICommentLikeResponse,
  ICommentListResponse,
  ICommentMutationResponse,
  IConversationActiveCallResponse,
  ICreateAccountPayload,
  ICreateCommentPayload,
  ICreatePostPayload,
  ICreatePostResponse,
  IDeletePostResponse,
  IHealthResponse,
  ILoginPayload,
  ILoginResponse,
  ILogoutResponse,
  IMyCvResponse,
  IMyPostsResponse,
  INotificationItem,
  INotificationListResponse,
  INotificationReadResponse,
  INotificationsReadAllResponse,
  IPostAuthorProfile,
  IPostItem,
  IPostList,
  IPostTranslations,
  IPublicCvData,
  IPublicCvResponse,
  IPublicCvUser,
  IRegisterResponse,
  IResendVerificationPayload,
  IResendVerificationResponse,
  ISendChatMessagePayload,
  ISendChatMessageResponse,
  ISharedPostPreview,
  IUpdatePostPayload,
  IUpdatePostResponse,
  IUploadImageResponse,
  IUserProfile,
  IVerifyEmailResponse,
  LanguageCode,
  MediaViewerItem,
  NotificationStreamPayload,
  OpenMediaViewerRequest,
  OpenMediaViewerResult,
  PresenceClientKind,
  RawPostItem,
} from '../types/models';
import { POST_LOCALE_ORDER, isSupportedPostLocale } from '../utils/postLocalization';
import {
  buildPostDetailCacheKey,
  buildPostListCacheKey,
  clearAllPostCaches,
  hydratePostDetailFromStorage,
  hydratePostListFromStorage,
  invalidatePostDetailCache,
  invalidatePostListCache,
  readCachedPostDetail,
  readCachedPostList,
  readCachedRecentPosts,
  runSingleflightPostDetail,
  runSingleflightPostList,
  writeCachedPostDetail,
  writeCachedPostList,
  type CachedLookupResult,
} from './postCache';

export const DEFAULT_PRODUCTION_API_URL = 'https://api.codeandcafe.com';

export const API_ENDPOINTS = {
  HEALTH: '/health',
  ABOUT: '/api/about',
  POSTS: '/api/posts',
  CATEGORIES: '/api/categories',
  COMMENTS: '/api/comments',
  NOTIFICATIONS: '/api/notifications',
  CHAT: '/api/chat',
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

const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
const SSE_ERROR_FALLBACK_THRESHOLD = 3;
const EVENT_SOURCE_OPEN = 1;
const EVENT_SOURCE_CLOSED = 2;
const COMMENT_POLL_INTERVAL_MS = 15_000;
const NOTIFICATION_POLL_INTERVAL_MS = 30_000;
const CHAT_POLL_INTERVAL_MS = 6_000;
const CHAT_SSE_RECONNECT_BASE_MS = 1_500;
const CHAT_SSE_RECONNECT_MAX_MS = 20_000;

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/g;
const SAFE_HTTP_URL_REGEX = /^https?:\/\/[^/\s\\]+/i;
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

function isDangerousMediaScheme(cleaned: string): boolean {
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

export function normalizeProfile(raw: Partial<IUserProfile> | null | undefined): IUserProfile {
  const profile: IUserProfile = {
    id: typeof raw?.id === 'string' ? raw.id : '',
    username: typeof raw?.username === 'string' ? raw.username : '',
    email: typeof raw?.email === 'string' ? raw.email : '',
  };
  if (typeof raw?.fullName === 'string' && raw.fullName.trim().length > 0) {
    profile.fullName = raw.fullName.trim();
  }
  if (typeof raw?.avatarImageUrl === 'string') {
    const resolvedAvatar = resolveMediaUrl(raw.avatarImageUrl);
    if (resolvedAvatar) {
      profile.avatarImageUrl = resolvedAvatar;
    }
  }
  if (typeof raw?.dateOfBirth === 'string' && raw.dateOfBirth.trim().length > 0) {
    profile.dateOfBirth = raw.dateOfBirth.trim();
  }
  if (typeof raw?.userRole === 'string' && raw.userRole.trim().length > 0) {
    profile.userRole = raw.userRole.trim();
  }
  return profile;
}

export function normalizePost(raw: RawPostItem): IPostItem {
  const rawId = raw.id ?? raw._id ?? raw.post_id;
  const resolvedId =
    typeof rawId === 'string' && rawId.trim().length > 0
      ? rawId.trim()
      : typeof rawId === 'number' && Number.isFinite(rawId)
        ? String(rawId)
        : '';
  const fallbackOid =
    typeof raw._id === 'string' && raw._id.trim().length > 0
      ? raw._id.trim()
      : resolvedId || raw.slug || raw.title || '';

  const rawAuthorProfile = raw.authorProfile;
  const authorProfile: IPostAuthorProfile | undefined =
    rawAuthorProfile &&
    typeof rawAuthorProfile === 'object' &&
    (typeof rawAuthorProfile.id === 'string' || typeof rawAuthorProfile.username === 'string')
      ? {
          id: typeof rawAuthorProfile.id === 'string' ? rawAuthorProfile.id : '',
          username: typeof rawAuthorProfile.username === 'string' ? rawAuthorProfile.username : '',
          fullName: typeof rawAuthorProfile.fullName === 'string' ? rawAuthorProfile.fullName : '',
          avatarUrl: resolveMediaUrl(rawAuthorProfile.avatarUrl),
        }
      : undefined;

  const rawUserId = raw.user_id ?? raw.author_id ?? raw.authorId;
  const resolvedImage = resolveMediaUrl(raw.image);
  const cleanedRawImage =
    typeof raw.image === 'string' ? raw.image.replace(CONTROL_CHAR_REGEX, '').trim() : '';
  const legacyRawImage =
    !resolvedImage && cleanedRawImage.length > 0 && !isDangerousMediaScheme(cleanedRawImage)
      ? cleanedRawImage
      : undefined;

  const rawDefaultLocale =
    typeof raw.defaultLocale === 'string' ? raw.defaultLocale.trim().toLowerCase() : '';
  const defaultLocale: LanguageCode | undefined = isSupportedPostLocale(rawDefaultLocale)
    ? rawDefaultLocale
    : undefined;

  let translations: IPostTranslations | undefined;
  if (raw.translations && typeof raw.translations === 'object' && !Array.isArray(raw.translations)) {
    const normalizedTranslations: IPostTranslations = {};
    for (const [rawKey, rawEntry] of Object.entries(raw.translations as Record<string, unknown>)) {
      const normalizedKey = rawKey.trim().toLowerCase();
      if (
        !isSupportedPostLocale(normalizedKey) ||
        !rawEntry ||
        typeof rawEntry !== 'object' ||
        Array.isArray(rawEntry)
      ) {
        continue;
      }
      const entry = rawEntry as Record<string, unknown>;
      const entryTitle = typeof entry.title === 'string' ? entry.title : '';
      const entryDescription = typeof entry.description === 'string' ? entry.description : '';
      const entryContent = typeof entry.content === 'string' ? entry.content : undefined;
      if (
        entryTitle.trim().length > 0 ||
        entryDescription.trim().length > 0 ||
        (entryContent !== undefined && entryContent.trim().length > 0)
      ) {
        normalizedTranslations[normalizedKey] =
          entryContent !== undefined
            ? { title: entryTitle, description: entryDescription, content: entryContent }
            : { title: entryTitle, description: entryDescription };
      }
    }
    if (Object.keys(normalizedTranslations).length > 0) {
      translations = normalizedTranslations;
    }
  }

  let availableLocales: LanguageCode[] | undefined;
  if (Array.isArray(raw.availableLocales)) {
    const seen = new Set<LanguageCode>();
    const normalizedLocales: LanguageCode[] = [];
    for (const item of raw.availableLocales) {
      const normalizedCode = typeof item === 'string' ? item.trim().toLowerCase() : '';
      if (isSupportedPostLocale(normalizedCode) && !seen.has(normalizedCode)) {
        seen.add(normalizedCode);
        normalizedLocales.push(normalizedCode);
      }
    }
    if (normalizedLocales.length > 0) {
      availableLocales = normalizedLocales;
    }
  }
  if (!availableLocales && translations) {
    const derived = POST_LOCALE_ORDER.filter((loc) => Boolean(translations?.[loc]));
    if (derived.length > 0) {
      availableLocales = derived;
    }
  }

  return {
    id: resolvedId || fallbackOid,
    _id: String(fallbackOid),
    title: typeof raw.title === 'string' ? raw.title : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    content: typeof raw.content === 'string' ? raw.content : '',
    ...(defaultLocale ? { defaultLocale } : {}),
    ...(availableLocales ? { availableLocales } : {}),
    ...(translations ? { translations } : {}),
    image: resolvedImage,
    ...(legacyRawImage ? { rawImage: legacyRawImage } : {}),
    categories: Array.isArray(raw.categories)
      ? raw.categories.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      : [],
    slug: typeof raw.slug === 'string' ? raw.slug : '',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
    user_id:
      typeof rawUserId === 'string' && rawUserId.trim().length > 0
        ? rawUserId.trim()
        : undefined,
    author: typeof raw.author === 'string' ? raw.author : undefined,
    ...(authorProfile ? { authorProfile } : {}),
    ...(typeof raw.isOwner === 'boolean' ? { isOwner: raw.isOwner } : {}),
    ...(typeof raw.canEdit === 'boolean' ? { canEdit: raw.canEdit } : {}),
  };
}

export function canEditPost(
  post: Pick<IPostItem, 'user_id' | 'authorProfile' | 'isOwner' | 'canEdit'> | null | undefined,
  viewer:
    | {
        isLoggedIn: boolean;
        userId?: string | null;
        user?: Pick<IUserProfile, 'id'> | null;
      }
    | null
    | undefined,
): boolean {
  if (!post || !viewer?.isLoggedIn) {
    return false;
  }
  const viewerId = (viewer.user?.id || viewer.userId || '').trim().toLowerCase();
  const postOwnerId = (post.user_id || post.authorProfile?.id || '').trim().toLowerCase();

  if (viewerId && postOwnerId) {
    return viewerId === postOwnerId;
  }
  if (post.canEdit === true || post.isOwner === true) {
    return true;
  }
  return false;
}

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

function resolveFetch(): FetchFn {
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

type EventSourceCtor = new (url: string) => EventSource;

function resolveEventSource(): EventSourceCtor | null {
  if (typeof globalThis.EventSource === 'function') {
    return globalThis.EventSource as unknown as EventSourceCtor;
  }
  const lynxEs = getLynxRuntime()?.EventSource;
  if (typeof lynxEs === 'function') {
    return lynxEs as EventSourceCtor;
  }
  return null;
}

function isEventSourceClosed(source: EventSource | null): boolean {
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

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  token?: string | null;
  headers?: Record<string, string>;
  timeoutMs?: number;
  cache?: RequestCache;
  keepalive?: boolean;
}

async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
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

export async function getHealth(): Promise<IHealthResponse> {
  return apiRequest<IHealthResponse>(API_ENDPOINTS.HEALTH);
}

export async function getAbout(): Promise<IAboutResponse> {
  const raw = await apiRequest<IAboutResponse>(API_ENDPOINTS.ABOUT);
  const rawName = typeof raw?.name === 'string' ? raw.name.trim() : '';
  const normalizedName =
    !rawName || /^cnc\s*blog\s*backend\s*api$/i.test(rawName)
      ? 'Code & Cafe Go API'
      : rawName.replace(/cnc\s*blog/gi, 'Code & Cafe');
  return {
    ...raw,
    name: normalizedName,
  };
}

interface RawPostListResponse {
  posts?: RawPostItem[];
  totalPosts?: number;
  totalPage?: number;
  currentPage?: number;
}

export interface PostFetchOptions {
  forceRefresh?: boolean;
}

export function getCachedPosts(
  pageNumber = 1,
  pageSize = 6,
  token?: string | null,
): CachedLookupResult<IPostList> | null {
  const effectiveToken = token !== undefined ? token : currentAuthToken;
  return readCachedPostList(getApiBaseUrl(), pageNumber, pageSize, effectiveToken);
}

export function hydratePostListCache(
  pageNumber = 1,
  pageSize = 6,
  token?: string | null,
): Promise<CachedLookupResult<IPostList> | null> {
  const effectiveToken = token !== undefined ? token : currentAuthToken;
  return hydratePostListFromStorage(getApiBaseUrl(), pageNumber, pageSize, effectiveToken);
}

export function getCachedRecentPosts(
  limit = 3,
  token?: string | null,
): { posts: IPostItem[]; isFresh: boolean } | null {
  const effectiveToken = token !== undefined ? token : currentAuthToken;
  return readCachedRecentPosts(getApiBaseUrl(), limit, effectiveToken);
}

export function getCachedPostDetail(
  slugOrTitle: string,
  token?: string | null,
): CachedLookupResult<IPostItem> | null {
  const effectiveToken = token !== undefined ? token : currentAuthToken;
  return readCachedPostDetail(getApiBaseUrl(), slugOrTitle, effectiveToken);
}

export function hydratePostDetailCache(
  slugOrTitle: string,
  token?: string | null,
): Promise<CachedLookupResult<IPostItem> | null> {
  const effectiveToken = token !== undefined ? token : currentAuthToken;
  return hydratePostDetailFromStorage(getApiBaseUrl(), slugOrTitle, effectiveToken);
}

export function invalidatePostCache(idOrSlug?: string): void {
  invalidatePostListCache();
  if (idOrSlug) {
    invalidatePostDetailCache(idOrSlug);
  }
}

export function clearPostCache(clearPersistent = true): void {
  clearAllPostCaches(clearPersistent);
}

export async function getPosts(
  pageNumber = 1,
  pageSize = 6,
  token?: string,
  options?: PostFetchOptions,
): Promise<IPostList> {
  const baseUrl = getApiBaseUrl();
  const effectiveToken = token !== undefined ? token : currentAuthToken;
  const cacheKey = buildPostListCacheKey(baseUrl, pageNumber, pageSize, effectiveToken);
  const query = `?pageNumber=${encodeURIComponent(String(pageNumber))}&pageSize=${encodeURIComponent(String(pageSize))}`;

  const fetchNetwork = async (): Promise<IPostList> => {
    const raw = await apiRequest<RawPostListResponse>(`${API_ENDPOINTS.POSTS}${query}`, {
      ...(token !== undefined ? { token } : {}),
    });
    const posts = Array.isArray(raw?.posts) ? raw.posts.map(normalizePost) : [];
    const totalPosts = typeof raw?.totalPosts === 'number' ? raw.totalPosts : posts.length;
    const totalPage =
      typeof raw?.totalPage === 'number' && raw.totalPage > 0
        ? raw.totalPage
        : Math.max(1, Math.ceil(totalPosts / Math.max(1, pageSize)));
    const currentPage =
      typeof raw?.currentPage === 'number' && raw.currentPage > 0 ? raw.currentPage : pageNumber;

    const result: IPostList = {
      posts,
      totalPosts,
      totalPage,
      currentPage,
    };
    writeCachedPostList(baseUrl, pageNumber, pageSize, effectiveToken, result);
    return result;
  };

  if (options?.forceRefresh) {
    return fetchNetwork();
  }
  return runSingleflightPostList(cacheKey, fetchNetwork);
}

export async function getMyPosts(token?: string): Promise<IMyPostsResponse> {
  const raw = await apiRequest<RawPostListResponse>(API_ENDPOINTS.ME_POSTS, {
    method: 'GET',
    token,
  });
  const posts = Array.isArray(raw?.posts) ? raw.posts.map(normalizePost) : [];
  return { posts };
}

export async function getPostDetail(
  slugOrTitle: string,
  token?: string,
  options?: PostFetchOptions,
): Promise<IPostItem> {
  const baseUrl = getApiBaseUrl();
  const effectiveToken = token !== undefined ? token : currentAuthToken;
  const cacheKey = buildPostDetailCacheKey(baseUrl, slugOrTitle, effectiveToken);

  const fetchNetwork = async (): Promise<IPostItem> => {
    const raw = await apiRequest<RawPostItem>(
      `${API_ENDPOINTS.POSTS}/${encodeURIComponent(slugOrTitle)}`,
      {
        ...(token !== undefined ? { token } : {}),
      },
    );
    const normalized = normalizePost(raw);
    writeCachedPostDetail(baseUrl, slugOrTitle, effectiveToken, normalized);
    return normalized;
  };

  if (options?.forceRefresh) {
    return fetchNetwork();
  }
  return runSingleflightPostDetail(cacheKey, fetchNetwork);
}

export function prefetchPostDetail(slugOrTitle: string, token?: string): void {
  const cleanRef = (slugOrTitle || '').trim();
  if (!cleanRef) {
    return;
  }
  const effectiveToken = token !== undefined ? token : currentAuthToken;
  const cached = readCachedPostDetail(getApiBaseUrl(), cleanRef, effectiveToken);
  if (cached?.isFresh) {
    return;
  }
  void getPostDetail(cleanRef, token).catch(() => {
    // Prefetch failures are non-fatal; PostDetailScreen handles active errors.
  });
}

interface RawCreatePostResponse {
  message?: string;
  post?: RawPostItem;
}

export async function createPost(
  payload: ICreatePostPayload,
  token?: string,
): Promise<ICreatePostResponse> {
  const raw = await apiRequest<RawCreatePostResponse>(API_ENDPOINTS.POSTS, {
    method: 'POST',
    body: payload,
    token,
  });
  const post = normalizePost(raw?.post ?? {});
  invalidatePostListCache();
  if (post.slug || post.id) {
    const effectiveToken = token !== undefined ? token : currentAuthToken;
    writeCachedPostDetail(getApiBaseUrl(), post.slug || post.id, effectiveToken, post);
  }
  return {
    message: raw?.message ?? 'Post created successfully',
    post,
  };
}

export async function updatePost(
  idOrSlug: string,
  payload: IUpdatePostPayload,
  token?: string,
): Promise<IUpdatePostResponse> {
  const raw = await apiRequest<RawCreatePostResponse>(
    `${API_ENDPOINTS.POSTS}/${encodeURIComponent(idOrSlug)}`,
    {
      method: 'PUT',
      body: payload,
      token,
    },
  );
  const post = normalizePost(raw?.post ?? {});
  invalidatePostListCache();
  invalidatePostDetailCache(idOrSlug);
  if (post.slug || post.id) {
    const effectiveToken = token !== undefined ? token : currentAuthToken;
    writeCachedPostDetail(getApiBaseUrl(), post.slug || post.id, effectiveToken, post);
  }
  return {
    message: raw?.message ?? 'Post updated successfully',
    post,
  };
}

interface RawDeletePostResponse {
  message?: string;
  deleted?: boolean;
  postId?: string;
  slug?: string;
}

export async function deletePost(
  idOrSlug: string,
  token?: string | null,
): Promise<IDeletePostResponse> {
  const raw = await apiRequest<RawDeletePostResponse>(
    `${API_ENDPOINTS.POSTS}/${encodeURIComponent(idOrSlug)}`,
    {
      method: 'DELETE',
      token,
    },
  );
  invalidatePostListCache();
  invalidatePostDetailCache(idOrSlug);
  if (typeof raw?.slug === 'string' && raw.slug) {
    invalidatePostDetailCache(raw.slug);
  }
  if (typeof raw?.postId === 'string' && raw.postId) {
    invalidatePostDetailCache(raw.postId);
  }
  return {
    message: raw?.message ?? 'Post deleted successfully',
    ...(typeof raw?.deleted === 'boolean' ? { deleted: raw.deleted } : {}),
    ...(typeof raw?.postId === 'string' ? { postId: raw.postId } : {}),
    ...(typeof raw?.slug === 'string' ? { slug: raw.slug } : {}),
  };
}

export async function getCategories(query: string): Promise<string[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }
  const raw = await apiRequest<unknown>(
    `${API_ENDPOINTS.CATEGORIES}/${encodeURIComponent(trimmed)}`,
  );
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

export async function registerUser(payload: ICreateAccountPayload): Promise<IRegisterResponse> {
  const raw = await apiRequest<Partial<IRegisterResponse>>(API_ENDPOINTS.CREATE_USER, {
    method: 'POST',
    body: payload,
  });
  return {
    message: typeof raw?.message === 'string' ? raw.message : '',
    requiresVerification: Boolean(raw?.requiresVerification),
    ...(typeof raw?.email === 'string' && raw.email.trim().length > 0
      ? { email: raw.email.trim() }
      : {}),
    ...(typeof raw?.verificationSent === 'boolean'
      ? { verificationSent: raw.verificationSent }
      : {}),
    ...(typeof raw?.expiresInHours === 'number' && Number.isFinite(raw.expiresInHours)
      ? { expiresInHours: raw.expiresInHours }
      : {}),
  };
}

export async function verifyEmailToken(
  token: string,
  locale?: LanguageCode | string,
): Promise<IVerifyEmailResponse> {
  const normalizedLocale =
    typeof locale === 'string' && locale.trim().length > 0 ? locale.trim() : 'vi';
  return apiRequest<IVerifyEmailResponse>(API_ENDPOINTS.VERIFY_EMAIL, {
    method: 'POST',
    body: {
      token: token.trim(),
      locale: normalizedLocale,
    },
    token: null,
  });
}

export async function resendVerificationEmail(
  payload: IResendVerificationPayload,
): Promise<IResendVerificationResponse> {
  const body: Record<string, string> = {
    locale:
      typeof payload.locale === 'string' && payload.locale.trim().length > 0
        ? payload.locale.trim()
        : 'vi',
  };
  if (typeof payload.email === 'string' && payload.email.trim().length > 0) {
    body.email = payload.email.trim();
  }
  if (typeof payload.username === 'string' && payload.username.trim().length > 0) {
    body.username = payload.username.trim();
  }
  if (typeof payload.identifier === 'string' && payload.identifier.trim().length > 0) {
    body.identifier = payload.identifier.trim();
  }
  return apiRequest<IResendVerificationResponse>(API_ENDPOINTS.RESEND_VERIFICATION, {
    method: 'POST',
    body,
    token: null,
  });
}

export async function loginUser(payload: ILoginPayload): Promise<ILoginResponse> {
  return apiRequest<ILoginResponse>(API_ENDPOINTS.LOGIN, {
    method: 'POST',
    body: payload,
  });
}

export async function requestPasswordReset(
  email: string,
  locale?: LanguageCode,
): Promise<{ message: string; sent: boolean }> {
  return apiRequest<{ message: string; sent: boolean }>(API_ENDPOINTS.FORGOT_PASSWORD, {
    method: 'POST',
    body: {
      email: email.trim(),
      locale: locale || 'vi',
    },
  });
}

export async function getProfile(token?: string): Promise<IUserProfile> {
  const raw = await apiRequest<Partial<IUserProfile>>(API_ENDPOINTS.PROFILE, {
    method: 'GET',
    token,
  });
  return normalizeProfile(raw);
}

export async function getMyCv(token?: string): Promise<IMyCvResponse> {
  const raw = await apiRequest<Partial<IMyCvResponse>>(API_ENDPOINTS.ME_CV, {
    method: 'GET',
    token,
  });
  const rawUser = raw?.user;
  return {
    user: {
      id: typeof rawUser?.id === 'string' ? rawUser.id : '',
      username: typeof rawUser?.username === 'string' ? rawUser.username : '',
      fullName: typeof rawUser?.fullName === 'string' ? rawUser.fullName : '',
      avatarImageUrl: resolveMediaUrl(rawUser?.avatarImageUrl),
      ...(typeof rawUser?.createdAt === 'string' ? { createdAt: rawUser.createdAt } : {}),
    },
    ...(raw?.cv && typeof raw.cv === 'object' ? { cv: raw.cv } : {}),
    ...(Array.isArray(raw?.posts) ? { posts: raw.posts } : {}),
    ...(typeof raw?.isCustomized === 'boolean' ? { isCustomized: raw.isCustomized } : {}),
    ...(typeof raw?.isOwner === 'boolean' ? { isOwner: raw.isOwner } : {}),
    ...(typeof raw?.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
  };
}

export async function getPublicCv(username: string): Promise<IPublicCvResponse | null> {
  const cleanUsername = typeof username === 'string' ? username.trim().replace(/^@+/, '') : '';
  if (!cleanUsername) {
    return null;
  }

  try {
    const raw = await apiRequest<Partial<IPublicCvResponse>>(
      `${API_ENDPOINTS.PUBLIC_CV}/${encodeURIComponent(cleanUsername)}`,
      { method: 'GET', token: null },
    );
    if (!raw || typeof raw !== 'object' || !raw.user || !raw.cv || typeof raw.cv !== 'object') {
      return null;
    }

    const rawUser = raw.user as Partial<IPublicCvUser>;
    const user: IPublicCvUser = {
      id: typeof rawUser.id === 'string' ? rawUser.id : '',
      username: typeof rawUser.username === 'string' && rawUser.username.trim()
        ? rawUser.username.trim()
        : cleanUsername,
      fullName: typeof rawUser.fullName === 'string' ? rawUser.fullName : '',
      avatarImageUrl: typeof rawUser.avatarImageUrl === 'string' ? rawUser.avatarImageUrl : '',
      ...(typeof rawUser.createdAt === 'string' ? { createdAt: rawUser.createdAt } : {}),
    };

    const cv = raw.cv as IPublicCvData;
    return {
      user,
      cv,
      ...(Array.isArray(raw.posts)
        ? { posts: raw.posts.map((p) => normalizePost(p as RawPostItem)) }
        : {}),
      ...(typeof raw.isCustomized === 'boolean' ? { isCustomized: raw.isCustomized } : {}),
      ...(typeof raw.isOwner === 'boolean' ? { isOwner: raw.isOwner } : {}),
      ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
    };
  } catch {
    return null;
  }
}

export async function uploadImage(
  file: File | Blob,
  filename: string,
  token?: string,
): Promise<IUploadImageResponse> {
  const url = `${getApiBaseUrl()}${API_ENDPOINTS.UPLOAD_IMAGE}`;
  const effectiveToken = token !== undefined ? token : currentAuthToken;

  if (typeof FormData === 'undefined') {
    throw new ApiError(0, 'Multipart FormData is unavailable in this runtime');
  }

  const formData = new FormData();
  const safeFilename =
    typeof filename === 'string' && filename.trim().length > 0 ? filename.trim() : 'image.png';
  formData.append('file', file, safeFilename);

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (effectiveToken) {
    headers.Authorization = `Bearer ${effectiveToken}`;
  }

  const fetchFn = resolveFetch();
  let controller: AbortController | null = null;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;

  if (typeof AbortController !== 'undefined') {
    try {
      controller = new AbortController();
      timeoutId = setTimeout(() => {
        try {
          controller?.abort();
        } catch {
          // ignore abort errors
        }
      }, DEFAULT_REQUEST_TIMEOUT_MS * 2);
    } catch {
      controller = null;
    }
  }

  let response: Response;
  try {
    const init: RequestInit = {
      method: 'POST',
      headers,
      body: formData,
    };
    if (controller) {
      init.signal = controller.signal;
    }
    response = await fetchFn(url, init);
  } catch (err) {
    const isAbort =
      (err instanceof Error && err.name === 'AbortError') || Boolean(controller?.signal?.aborted);
    const msg = isAbort
      ? 'Request timed out'
      : err instanceof Error
        ? err.message
        : 'Image upload failed';
    throw new ApiError(0, msg, err);
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }

  const rawText = await response.text();
  let parsed: unknown = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = rawText;
    }
  }

  if (!response.ok) {
    if (response.status === 401 && Boolean(effectiveToken)) {
      try {
        onUnauthorizedHandler?.();
      } catch {
        // Never mask ApiError if unauthorized handler throws
      }
    }
    const obj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    const errMsg =
      (typeof obj?.message === 'string' && obj.message) ||
      (typeof obj?.error === 'string' && obj.error) ||
      (typeof parsed === 'string' && parsed.trim()) ||
      `Upload failed with status ${response.status}`;
    throw new ApiError(response.status, errMsg, parsed);
  }

  const obj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  const rawFilePath =
    (typeof obj?.filePath === 'string' && obj.filePath.trim()) ||
    (typeof obj?.url === 'string' && obj.url.trim()) ||
    '';
  if (!rawFilePath) {
    throw new ApiError(500, 'Upload response did not include filePath', parsed);
  }

  const resolvedUrl = resolveMediaUrl(rawFilePath) || rawFilePath;
  return {
    ...(typeof obj?.message === 'string' ? { message: obj.message } : {}),
    filePath: resolvedUrl,
    url: resolvedUrl,
  };
}

export async function logoutAuth(): Promise<ILogoutResponse> {
  return apiRequest<ILogoutResponse>(API_ENDPOINTS.AUTH_LOGOUT, {
    method: 'GET',
  });
}

export function getRauthySsoUrl(): string {
  const base = getApiBaseUrl() || DEFAULT_PRODUCTION_API_URL;
  return `${base}${API_ENDPOINTS.AUTH_RAUTHY}`;
}

export function normalizeComment(raw: Partial<ICommentItem> | null | undefined): ICommentItem {
  const replies = Array.isArray(raw?.replies) ? raw.replies.map((r) => normalizeComment(r)) : [];
  return {
    id: typeof raw?.id === 'string' ? raw.id : '',
    postId: typeof raw?.postId === 'string' ? raw.postId : '',
    postSlug: typeof raw?.postSlug === 'string' ? raw.postSlug : '',
    parentId: typeof raw?.parentId === 'string' && raw.parentId ? raw.parentId : null,
    replyToCommentId:
      typeof raw?.replyToCommentId === 'string' && raw.replyToCommentId
        ? raw.replyToCommentId
        : null,
    replyToUser:
      raw?.replyToUser && typeof raw.replyToUser === 'object'
        ? {
            id: typeof raw.replyToUser.id === 'string' ? raw.replyToUser.id : '',
            username: typeof raw.replyToUser.username === 'string' ? raw.replyToUser.username : '',
            fullName: typeof raw.replyToUser.fullName === 'string' ? raw.replyToUser.fullName : '',
          }
        : null,
    author: {
      id: typeof raw?.author?.id === 'string' ? raw.author.id : '',
      username: typeof raw?.author?.username === 'string' ? raw.author.username : 'unknown',
      fullName: typeof raw?.author?.fullName === 'string' ? raw.author.fullName : '',
      avatarUrl: resolveMediaUrl(raw?.author?.avatarUrl),
    },
    content: typeof raw?.content === 'string' ? raw.content : '',
    mentionedUsernames: Array.isArray(raw?.mentionedUsernames)
      ? raw.mentionedUsernames.filter((u): u is string => typeof u === 'string' && u.length > 0)
      : [],
    likeCount: typeof raw?.likeCount === 'number' && Number.isFinite(raw.likeCount) ? raw.likeCount : 0,
    hasLiked: Boolean(raw?.hasLiked),
    isOwner: Boolean(raw?.isOwner),
    createdAt: typeof raw?.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : '',
    replies,
  };
}

function countCommentTree(comments: ICommentItem[]): number {
  return comments.reduce((acc, item) => acc + 1 + countCommentTree(item.replies ?? []), 0);
}

function flattenComments(comments: ICommentItem[]): ICommentItem[] {
  const flat: ICommentItem[] = [];
  for (const item of comments) {
    flat.push(item);
    if (Array.isArray(item.replies) && item.replies.length > 0) {
      flat.push(...flattenComments(item.replies));
    }
  }
  return flat;
}

export async function getPostComments(
  postRef: string,
  token?: string,
): Promise<ICommentListResponse> {
  const raw = await apiRequest<Partial<ICommentListResponse>>(
    `${API_ENDPOINTS.POSTS}/${encodeURIComponent(postRef)}/comments`,
    { method: 'GET', token },
  );
  const comments = Array.isArray(raw?.comments) ? raw.comments.map((c) => normalizeComment(c)) : [];
  const totalCount =
    typeof raw?.totalCount === 'number' && Number.isFinite(raw.totalCount)
      ? raw.totalCount
      : countCommentTree(comments);

  return {
    postId: typeof raw?.postId === 'string' ? raw.postId : '',
    postSlug: typeof raw?.postSlug === 'string' ? raw.postSlug : postRef,
    totalCount,
    comments,
  };
}

export async function createPostComment(
  postRef: string,
  payload: ICreateCommentPayload,
  token?: string,
): Promise<ICommentMutationResponse> {
  const body: Record<string, string> = {
    content: payload.content,
  };
  if (typeof payload.parentId === 'string' && payload.parentId.trim().length > 0) {
    body.parentId = payload.parentId.trim();
  }
  if (typeof payload.replyToCommentId === 'string' && payload.replyToCommentId.trim().length > 0) {
    body.replyToCommentId = payload.replyToCommentId.trim();
  }

  const raw = await apiRequest<Partial<ICommentMutationResponse>>(
    `${API_ENDPOINTS.POSTS}/${encodeURIComponent(postRef)}/comments`,
    {
      method: 'POST',
      body,
      token,
    },
  );
  return {
    message: typeof raw?.message === 'string' ? raw.message : 'Comment posted successfully',
    comment: normalizeComment(raw?.comment),
  };
}

export async function updateComment(
  commentId: string,
  content: string,
  token?: string,
): Promise<ICommentMutationResponse> {
  const raw = await apiRequest<Partial<ICommentMutationResponse>>(
    `${API_ENDPOINTS.COMMENTS}/${encodeURIComponent(commentId)}`,
    {
      method: 'PUT',
      body: { content },
      token,
    },
  );
  return {
    message: typeof raw?.message === 'string' ? raw.message : 'Comment updated successfully',
    comment: normalizeComment(raw?.comment),
  };
}

export async function deleteComment(
  commentId: string,
  token?: string,
): Promise<ICommentDeleteResponse> {
  const raw = await apiRequest<Partial<ICommentDeleteResponse>>(
    `${API_ENDPOINTS.COMMENTS}/${encodeURIComponent(commentId)}`,
    {
      method: 'DELETE',
      token,
    },
  );
  return {
    message: typeof raw?.message === 'string' ? raw.message : 'Comment deleted successfully',
    deletedIds: Array.isArray(raw?.deletedIds)
      ? raw.deletedIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : [commentId],
  };
}

export async function toggleCommentLike(
  commentId: string,
  token?: string,
): Promise<ICommentLikeResponse> {
  const raw = await apiRequest<Partial<ICommentLikeResponse>>(
    `${API_ENDPOINTS.COMMENTS}/${encodeURIComponent(commentId)}/like`,
    {
      method: 'POST',
      token,
    },
  );
  return {
    commentId: typeof raw?.commentId === 'string' ? raw.commentId : commentId,
    likeCount: typeof raw?.likeCount === 'number' && Number.isFinite(raw.likeCount) ? raw.likeCount : 0,
    hasLiked: Boolean(raw?.hasLiked),
  };
}

function normalizeNotification(
  raw: Partial<INotificationItem> | null | undefined,
): INotificationItem {
  const kind =
    raw?.kind === 'reply' ||
    raw?.kind === 'mention' ||
    raw?.kind === 'post_comment' ||
    raw?.kind === 'comment_like'
      ? raw.kind
      : 'post_comment';

  return {
    id: typeof raw?.id === 'string' ? raw.id : '',
    kind,
    actor: {
      id: typeof raw?.actor?.id === 'string' ? raw.actor.id : '',
      username: typeof raw?.actor?.username === 'string' ? raw.actor.username : 'unknown',
      fullName: typeof raw?.actor?.fullName === 'string' ? raw.actor.fullName : '',
      avatarUrl: resolveMediaUrl(raw?.actor?.avatarUrl),
    },
    postId: typeof raw?.postId === 'string' ? raw.postId : '',
    postSlug: typeof raw?.postSlug === 'string' ? raw.postSlug : '',
    postTitle: typeof raw?.postTitle === 'string' ? raw.postTitle : '',
    commentId: typeof raw?.commentId === 'string' ? raw.commentId : '',
    preview: typeof raw?.preview === 'string' ? raw.preview : '',
    isRead: Boolean(raw?.isRead),
    createdAt: typeof raw?.createdAt === 'string' ? raw.createdAt : '',
  };
}

export async function getNotifications(
  limit = 30,
  token?: string,
): Promise<INotificationListResponse> {
  const raw = await apiRequest<Partial<INotificationListResponse>>(
    `${API_ENDPOINTS.NOTIFICATIONS}?limit=${encodeURIComponent(String(limit))}`,
    { method: 'GET', token },
  );
  const notifications = Array.isArray(raw?.notifications)
    ? raw.notifications.map((n) => normalizeNotification(n))
    : [];
  const unreadCount =
    typeof raw?.unreadCount === 'number' && Number.isFinite(raw.unreadCount)
      ? raw.unreadCount
      : notifications.filter((n) => !n.isRead).length;

  return {
    unreadCount,
    notifications,
  };
}

export async function markNotificationRead(
  notificationId: string,
  token?: string,
): Promise<INotificationReadResponse> {
  const raw = await apiRequest<Partial<INotificationReadResponse>>(
    `${API_ENDPOINTS.NOTIFICATIONS}/${encodeURIComponent(notificationId)}/read`,
    {
      method: 'PATCH',
      token,
    },
  );
  return {
    id: typeof raw?.id === 'string' ? raw.id : notificationId,
    isRead: raw?.isRead !== undefined ? Boolean(raw.isRead) : true,
    unreadCount:
      typeof raw?.unreadCount === 'number' && Number.isFinite(raw.unreadCount)
        ? raw.unreadCount
        : 0,
  };
}

export async function markAllNotificationsRead(
  token?: string,
): Promise<INotificationsReadAllResponse> {
  const raw = await apiRequest<Partial<INotificationsReadAllResponse>>(
    `${API_ENDPOINTS.NOTIFICATIONS}/read-all`,
    {
      method: 'POST',
      token,
    },
  );
  return {
    unreadCount:
      typeof raw?.unreadCount === 'number' && Number.isFinite(raw.unreadCount)
        ? raw.unreadCount
        : 0,
  };
}

export function getPostCommentsStreamUrl(postRef: string): string {
  return `${getApiBaseUrl()}${API_ENDPOINTS.POSTS}/${encodeURIComponent(postRef)}/comments/stream`;
}

export function getNotificationsStreamUrl(token: string): string {
  return `${getApiBaseUrl()}${API_ENDPOINTS.NOTIFICATIONS}/stream?token=${encodeURIComponent(token)}`;
}

export function subscribePostComments(
  postRef: string,
  onEvent: (payload: CommentStreamPayload) => void,
  onStatusChange?: (connected: boolean) => void,
  onResync?: () => void,
): () => void {
  const trimmedRef = postRef.trim();
  if (!trimmedRef) {
    onStatusChange?.(false);
    return () => {};
  }

  let disposed = false;
  let es: EventSource | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let pollInFlight = false;
  let consecutiveErrors = 0;

  const knownComments = new Map<string, { content: string; likeCount: number; updatedAt: string }>();
  let hasPollBaseline = false;

  const stopPolling = () => {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const runCommentPoll = async () => {
    if (disposed || pollInFlight) {
      return;
    }
    pollInFlight = true;
    try {
      const res = await getPostComments(trimmedRef);
      if (disposed) {
        return;
      }
      onStatusChange?.(true);

      const flat = flattenComments(res.comments);
      const nextIds = new Set<string>();

      for (const item of flat) {
        if (!item.id) {
          continue;
        }
        nextIds.add(item.id);
        const prev = knownComments.get(item.id);
        if (!prev) {
          onEvent({
            kind: 'comment_created',
            postId: res.postId,
            postSlug: res.postSlug || trimmedRef,
            commentId: item.id,
            parentId: item.parentId,
            comment: item,
            actorUserId: item.author.id,
          });
        } else {
          if (prev.content !== item.content || prev.updatedAt !== item.updatedAt) {
            onEvent({
              kind: 'comment_updated',
              postId: res.postId,
              postSlug: res.postSlug || trimmedRef,
              commentId: item.id,
              parentId: item.parentId,
              comment: item,
              actorUserId: item.author.id,
            });
          }
          if (prev.likeCount !== item.likeCount) {
            onEvent({
              kind: 'comment_liked',
              postId: res.postId,
              postSlug: res.postSlug || trimmedRef,
              commentId: item.id,
              parentId: item.parentId,
              likeCount: item.likeCount,
              actorUserId: item.author.id,
            });
          }
        }
        knownComments.set(item.id, {
          content: item.content,
          likeCount: item.likeCount,
          updatedAt: item.updatedAt,
        });
      }

      if (hasPollBaseline) {
        const removedIds: string[] = [];
        for (const existingId of knownComments.keys()) {
          if (!nextIds.has(existingId)) {
            removedIds.push(existingId);
          }
        }
        if (removedIds.length > 0) {
          for (const id of removedIds) {
            knownComments.delete(id);
          }
          onEvent({
            kind: 'comment_deleted',
            postId: res.postId,
            postSlug: res.postSlug || trimmedRef,
            commentId: removedIds[0],
            deletedIds: removedIds,
            actorUserId: '',
          });
        }
      }
      hasPollBaseline = true;
    } catch {
      if (!disposed) {
        onStatusChange?.(false);
      }
    } finally {
      pollInFlight = false;
    }
  };

  const startPolling = (immediate = false) => {
    if (disposed) {
      return;
    }
    if (pollTimer === null) {
      pollTimer = setInterval(() => {
        void runCommentPoll();
      }, COMMENT_POLL_INTERVAL_MS);
    }
    if (immediate) {
      void runCommentPoll();
    }
  };

  const EventSourceCtor = resolveEventSource();
  if (!EventSourceCtor) {
    onStatusChange?.(false);
    startPolling();
    return () => {
      disposed = true;
      stopPolling();
      onStatusChange?.(false);
    };
  }

  try {
    es = new EventSourceCtor(getPostCommentsStreamUrl(trimmedRef));
  } catch {
    onStatusChange?.(false);
    startPolling();
    return () => {
      disposed = true;
      stopPolling();
      onStatusChange?.(false);
    };
  }

  const handleConnected = () => {
    if (disposed) {
      return;
    }
    consecutiveErrors = 0;
    stopPolling();
    onStatusChange?.(true);
  };

  const handleResync = () => {
    if (disposed) {
      return;
    }
    if (onResync) {
      onResync();
      return;
    }
    void runCommentPoll();
  };

  const handleComment = (event: Event) => {
    if (disposed) {
      return;
    }
    const msg = event as MessageEvent;
    if (typeof msg.data !== 'string' || !msg.data) {
      return;
    }
    try {
      const parsed = JSON.parse(msg.data) as Partial<CommentStreamPayload>;
      if (!parsed || typeof parsed.kind !== 'string') {
        return;
      }
      onEvent({
        kind: parsed.kind,
        postId: typeof parsed.postId === 'string' ? parsed.postId : '',
        postSlug: typeof parsed.postSlug === 'string' ? parsed.postSlug : trimmedRef,
        commentId: typeof parsed.commentId === 'string' ? parsed.commentId : '',
        parentId: typeof parsed.parentId === 'string' ? parsed.parentId : null,
        comment: parsed.comment ? normalizeComment(parsed.comment) : null,
        deletedIds: Array.isArray(parsed.deletedIds)
          ? parsed.deletedIds.filter((id): id is string => typeof id === 'string')
          : undefined,
        likeCount:
          typeof parsed.likeCount === 'number' && Number.isFinite(parsed.likeCount)
            ? parsed.likeCount
            : null,
        actorUserId: typeof parsed.actorUserId === 'string' ? parsed.actorUserId : '',
      });
    } catch {
      // ignore malformed SSE payloads
    }
  };

  const closeEventSource = () => {
    if (!es) {
      return;
    }
    const activeEs = es;
    es = null;
    try {
      activeEs.onopen = null;
      activeEs.onerror = null;
      activeEs.removeEventListener('connected', handleConnected);
      activeEs.removeEventListener('comment', handleComment);
      activeEs.removeEventListener('resync', handleResync);
      activeEs.close();
    } catch {
      // ignore close errors
    }
  };

  es.onopen = handleConnected;
  es.onerror = () => {
    if (disposed) {
      return;
    }
    consecutiveErrors += 1;
    onStatusChange?.(false);
    if (isEventSourceClosed(es)) {
      closeEventSource();
      startPolling(true);
      return;
    }
    if (consecutiveErrors >= SSE_ERROR_FALLBACK_THRESHOLD) {
      startPolling(true);
    }
  };
  es.addEventListener('connected', handleConnected);
  es.addEventListener('comment', handleComment);
  es.addEventListener('resync', handleResync);

  return () => {
    disposed = true;
    stopPolling();
    closeEventSource();
    onStatusChange?.(false);
  };
}

export function subscribeNotifications(
  token: string,
  onEvent: (payload: NotificationStreamPayload) => void,
  onStatusChange?: (connected: boolean) => void,
  onConnected?: (unreadCount: number) => void,
  onResync?: () => void,
): () => void {
  const trimmedToken = token.trim();
  if (!trimmedToken) {
    onStatusChange?.(false);
    return () => {};
  }

  let disposed = false;
  let es: EventSource | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let pollInFlight = false;
  let consecutiveErrors = 0;

  const knownNotifications = new Map<string, boolean>();

  const stopPolling = () => {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const runNotificationPoll = async () => {
    if (disposed || pollInFlight) {
      return;
    }
    pollInFlight = true;
    try {
      const res = await getNotifications(30, trimmedToken);
      if (disposed) {
        return;
      }
      onStatusChange?.(true);
      onConnected?.(res.unreadCount);

      // Process oldest -> newest so prepending in consumer keeps newest on top
      const ordered = [...res.notifications].reverse();
      for (const item of ordered) {
        if (!item.id) {
          continue;
        }
        const prevRead = knownNotifications.get(item.id);
        if (prevRead === undefined) {
          onEvent({
            kind: 'notification_created',
            unreadCount: res.unreadCount,
            notification: item,
            notificationId: item.id,
          });
        } else if (!prevRead && item.isRead) {
          onEvent({
            kind: 'notification_read',
            unreadCount: res.unreadCount,
            notification: null,
            notificationId: item.id,
          });
        }
        knownNotifications.set(item.id, item.isRead);
      }
    } catch {
      if (!disposed) {
        onStatusChange?.(false);
      }
    } finally {
      pollInFlight = false;
    }
  };

  const startPolling = (immediate = false) => {
    if (disposed) {
      return;
    }
    if (pollTimer === null) {
      pollTimer = setInterval(() => {
        void runNotificationPoll();
      }, NOTIFICATION_POLL_INTERVAL_MS);
    }
    if (immediate) {
      void runNotificationPoll();
    }
  };

  const EventSourceCtor = resolveEventSource();
  if (!EventSourceCtor) {
    onStatusChange?.(false);
    startPolling();
    return () => {
      disposed = true;
      stopPolling();
      onStatusChange?.(false);
    };
  }

  try {
    es = new EventSourceCtor(getNotificationsStreamUrl(trimmedToken));
  } catch {
    onStatusChange?.(false);
    startPolling();
    return () => {
      disposed = true;
      stopPolling();
      onStatusChange?.(false);
    };
  }

  const handleOpen = () => {
    if (disposed) {
      return;
    }
    consecutiveErrors = 0;
    stopPolling();
    onStatusChange?.(true);
  };

  const handleConnected = (event: Event) => {
    if (disposed) {
      return;
    }
    consecutiveErrors = 0;
    stopPolling();
    onStatusChange?.(true);
    const msg = event as MessageEvent;
    if (typeof msg.data === 'string' && msg.data) {
      try {
        const parsed = JSON.parse(msg.data) as { unreadCount?: number };
        if (typeof parsed?.unreadCount === 'number' && Number.isFinite(parsed.unreadCount)) {
          onConnected?.(parsed.unreadCount);
        }
      } catch {
        // ignore malformed connected payload
      }
    }
  };

  const handleResync = () => {
    if (disposed) {
      return;
    }
    if (onResync) {
      onResync();
      return;
    }
    void runNotificationPoll();
  };

  const handleNotification = (event: Event) => {
    if (disposed) {
      return;
    }
    const msg = event as MessageEvent;
    if (typeof msg.data !== 'string' || !msg.data) {
      return;
    }
    try {
      const parsed = JSON.parse(msg.data) as Partial<NotificationStreamPayload>;
      if (!parsed || typeof parsed.kind !== 'string') {
        return;
      }
      onEvent({
        kind: parsed.kind,
        unreadCount:
          typeof parsed.unreadCount === 'number' && Number.isFinite(parsed.unreadCount)
            ? parsed.unreadCount
            : 0,
        notification: parsed.notification ? normalizeNotification(parsed.notification) : null,
        notificationId:
          typeof parsed.notificationId === 'string' ? parsed.notificationId : null,
      });
    } catch {
      // ignore malformed SSE payloads
    }
  };

  const closeEventSource = () => {
    if (!es) {
      return;
    }
    const activeEs = es;
    es = null;
    try {
      activeEs.onopen = null;
      activeEs.onerror = null;
      activeEs.removeEventListener('connected', handleConnected);
      activeEs.removeEventListener('notification', handleNotification);
      activeEs.removeEventListener('resync', handleResync);
      activeEs.close();
    } catch {
      // ignore close errors
    }
  };

  es.onopen = handleOpen;
  es.onerror = () => {
    if (disposed) {
      return;
    }
    consecutiveErrors += 1;
    onStatusChange?.(false);
    if (isEventSourceClosed(es)) {
      closeEventSource();
      startPolling(true);
      return;
    }
    if (consecutiveErrors >= SSE_ERROR_FALLBACK_THRESHOLD) {
      startPolling(true);
    }
  };
  es.addEventListener('connected', handleConnected);
  es.addEventListener('notification', handleNotification);
  es.addEventListener('resync', handleResync);

  return () => {
    disposed = true;
    stopPolling();
    closeEventSource();
    onStatusChange?.(false);
  };
}

function normalizeOnlineClients(raw: unknown): PresenceClientKind[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<PresenceClientKind>();
  const clients: PresenceClientKind[] = [];
  for (const item of raw) {
    if ((item === 'web' || item === 'mobile') && !seen.has(item)) {
      seen.add(item);
      clients.push(item);
    }
  }
  return clients;
}

export function normalizeChatUserPresence(
  raw: Partial<IChatUserPresence> | null | undefined,
  fallbackUserId = '',
): IChatUserPresence | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const userId =
    typeof raw.userId === 'string' && raw.userId.trim().length > 0
      ? raw.userId.trim()
      : fallbackUserId.trim();
  if (!userId) {
    return null;
  }
  const lastSeenAt =
    typeof raw.lastSeenAt === 'string' && raw.lastSeenAt.trim().length > 0
      ? raw.lastSeenAt.trim()
      : null;
  return {
    userId,
    isOnline: Boolean(raw.isOnline),
    onlineClients: normalizeOnlineClients(raw.onlineClients),
    lastSeenAt,
  };
}

function normalizeChatUser(
  raw: Partial<IChatUserDirectory> | null | undefined,
): IChatUserDirectory {
  const nickname = typeof raw?.nickname === 'string' ? raw.nickname.trim() : '';
  const hasIsOnline = typeof raw?.isOnline === 'boolean';
  const hasLastSeenAt = typeof raw?.lastSeenAt === 'string' || raw?.lastSeenAt === null;
  const normalizedLastSeenAt =
    typeof raw?.lastSeenAt === 'string' && raw.lastSeenAt.trim().length > 0
      ? raw.lastSeenAt.trim()
      : null;
  const hasOnlineClients = Array.isArray(raw?.onlineClients);
  return {
    id: typeof raw?.id === 'string' ? raw.id : '',
    username: typeof raw?.username === 'string' ? raw.username : 'unknown',
    fullName: typeof raw?.fullName === 'string' ? raw.fullName : '',
    avatarUrl: resolveMediaUrl(raw?.avatarUrl),
    ...(nickname ? { nickname } : raw?.nickname === null ? { nickname: null } : {}),
    ...(hasIsOnline ? { isOnline: raw?.isOnline } : {}),
    ...(hasLastSeenAt ? { lastSeenAt: normalizedLastSeenAt } : {}),
    ...(hasOnlineClients ? { onlineClients: normalizeOnlineClients(raw?.onlineClients) } : {}),
  };
}

function normalizeChatParticipant(
  raw: Partial<IChatParticipant> | null | undefined,
): IChatParticipant {
  return {
    ...normalizeChatUser(raw),
    role: typeof raw?.role === 'string' && raw.role ? raw.role : 'member',
  };
}

function normalizeSharedPost(
  raw: Partial<ISharedPostPreview> | null | undefined,
): ISharedPostPreview | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const id = typeof raw.id === 'string' ? raw.id : '';
  const slug = typeof raw.slug === 'string' ? raw.slug : '';
  const title = typeof raw.title === 'string' ? raw.title : '';
  if (!id && !slug && !title) {
    return null;
  }
  return {
    id,
    slug,
    title,
    description: typeof raw.description === 'string' ? raw.description : '',
    image: resolveMediaUrl(raw.image),
    categories: Array.isArray(raw.categories)
      ? raw.categories.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      : [],
    authorUsername: typeof raw.authorUsername === 'string' ? raw.authorUsername : '',
    authorFullName: typeof raw.authorFullName === 'string' ? raw.authorFullName : '',
  };
}

export const SAFE_CHAT_VIDEO_MIMES = new Set<string>([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/ogg',
  'video/x-m4v',
  'video/3gpp',
  'video/x-matroska',
]);

export const SAFE_CHAT_IMAGE_MIMES = new Set<string>([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/heic',
  'image/heif',
]);

function normalizeMimeTypeBase(mimeType?: string | null): string {
  if (typeof mimeType !== 'string') {
    return '';
  }
  return mimeType.split(';')[0].trim().toLowerCase();
}

export function isSafeChatVideoMime(mimeType?: string | null): boolean {
  return SAFE_CHAT_VIDEO_MIMES.has(normalizeMimeTypeBase(mimeType));
}

export function isSafeChatImageMime(mimeType?: string | null): boolean {
  return SAFE_CHAT_IMAGE_MIMES.has(normalizeMimeTypeBase(mimeType));
}

export function isChatVideoAttachment(
  att: Pick<IChatAttachment, 'kind' | 'mimeType'> | null | undefined,
): boolean {
  if (!att) {
    return false;
  }
  return att.kind === 'video' || isSafeChatVideoMime(att.mimeType);
}

export function isChatImageAttachment(
  att: Pick<IChatAttachment, 'kind' | 'mimeType'> | null | undefined,
): boolean {
  if (!att) {
    return false;
  }
  const baseMime = normalizeMimeTypeBase(att.mimeType);
  if (baseMime === 'image/svg+xml') {
    return false;
  }
  return att.kind === 'image';
}

function normalizeChatAttachmentKind(raw: unknown, mimeType = ''): ChatAttachmentKind {
  const baseMime = normalizeMimeTypeBase(mimeType);
  if (baseMime === 'image/svg+xml') {
    return 'file';
  }
  if (raw === 'video' || isSafeChatVideoMime(baseMime)) {
    return 'video';
  }
  if (raw === 'image') {
    return 'image';
  }
  return 'file';
}

export function normalizeChatAttachment(
  raw: Partial<IChatAttachment> | null | undefined,
): IChatAttachment | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const downloadUrl = typeof raw.downloadUrl === 'string' ? raw.downloadUrl.trim() : '';
  if (!id && !downloadUrl) {
    return null;
  }
  const mimeType =
    typeof raw.mimeType === 'string' && raw.mimeType.trim()
      ? raw.mimeType.trim()
      : 'application/octet-stream';
  return {
    id,
    fileName: typeof raw.fileName === 'string' && raw.fileName.trim() ? raw.fileName.trim() : 'file',
    mimeType,
    sizeBytes:
      typeof raw.sizeBytes === 'number' && Number.isFinite(raw.sizeBytes) && raw.sizeBytes >= 0
        ? Math.floor(raw.sizeBytes)
        : 0,
    kind: normalizeChatAttachmentKind(raw.kind, mimeType),
    downloadUrl: downloadUrl || (id ? `${API_ENDPOINTS.CHAT}/attachments/${id}/download` : ''),
  };
}

export function normalizeChatReaction(
  raw: Partial<IChatReactionSummary> | null | undefined,
): IChatReactionSummary | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const emoji = typeof raw.emoji === 'string' ? raw.emoji.trim() : '';
  if (!emoji) {
    return null;
  }
  const userIds = Array.isArray(raw.userIds)
    ? raw.userIds.filter((uid): uid is string => typeof uid === 'string' && uid.trim().length > 0)
    : [];
  const count =
    typeof raw.count === 'number' && Number.isFinite(raw.count) && raw.count >= 0
      ? Math.floor(raw.count)
      : userIds.length;
  if (count <= 0) {
    return null;
  }
  return {
    emoji,
    count,
    userIds,
    reactedByMe: Boolean(raw.reactedByMe),
  };
}

export function normalizeChatReactions(raw: unknown): IChatReactionSummary[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const results: IChatReactionSummary[] = [];
  for (const item of raw) {
    const normalized = normalizeChatReaction(item as Partial<IChatReactionSummary>);
    if (normalized) {
      results.push(normalized);
    }
  }
  return results;
}

export function resolveChatAttachmentUrl(
  downloadUrl?: string | null,
  token?: string | null,
  options?: { inline?: boolean },
): string {
  if (typeof downloadUrl !== 'string') {
    return '';
  }
  const cleaned = downloadUrl.replace(CONTROL_CHAR_REGEX, '').trim();
  if (!cleaned || isDangerousMediaScheme(cleaned)) {
    return '';
  }

  let baseUrl = '';
  if (SAFE_HTTP_URL_REGEX.test(cleaned)) {
    baseUrl = cleaned;
  } else if (cleaned.startsWith('/')) {
    const apiBase = getApiBaseUrl();
    baseUrl = apiBase ? `${apiBase}${cleaned}` : cleaned;
  } else {
    return '';
  }

  const effectiveToken = token !== undefined ? token : currentAuthToken;
  const queryParts: string[] = [];
  if (options?.inline) {
    queryParts.push('inline=1');
  }
  if (typeof effectiveToken === 'string' && effectiveToken.trim().length > 0) {
    queryParts.push(`token=${encodeURIComponent(effectiveToken.trim())}`);
  }
  if (queryParts.length === 0) {
    return baseUrl;
  }
  const separator = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${separator}${queryParts.join('&')}`;
}

export function normalizeChatSticker(
  raw: Partial<IChatSticker> | null | undefined,
): IChatSticker | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const packId = typeof raw.packId === 'string' ? raw.packId.trim() : '';
  const url = resolveMediaUrl(raw.url);
  if (!id || !packId || !url) {
    return null;
  }
  const rawLabel =
    raw.label && typeof raw.label === 'object'
      ? (raw.label as Partial<Record<LanguageCode, unknown>>)
      : null;
  const fallbackLabel = id;
  const vi =
    typeof rawLabel?.vi === 'string' && rawLabel.vi.trim().length > 0
      ? rawLabel.vi.trim()
      : fallbackLabel;
  const en =
    typeof rawLabel?.en === 'string' && rawLabel.en.trim().length > 0
      ? rawLabel.en.trim()
      : vi;
  const ja =
    typeof rawLabel?.ja === 'string' && rawLabel.ja.trim().length > 0
      ? rawLabel.ja.trim()
      : en;
  const keywords = Array.isArray(raw.keywords)
    ? raw.keywords.filter((kw): kw is string => typeof kw === 'string' && kw.trim().length > 0)
    : undefined;
  const width =
    typeof raw.width === 'number' && Number.isFinite(raw.width) && raw.width > 0
      ? Math.floor(raw.width)
      : 512;
  const height =
    typeof raw.height === 'number' && Number.isFinite(raw.height) && raw.height > 0
      ? Math.floor(raw.height)
      : 512;

  return {
    packId,
    id,
    url,
    label: { vi, en, ja },
    ...(keywords && keywords.length > 0 ? { keywords } : {}),
    width,
    height,
  };
}

export function normalizeChatStickerPack(
  raw: Partial<IChatStickerPack> | null | undefined,
): IChatStickerPack | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!id) {
    return null;
  }
  const stickers = Array.isArray(raw.stickers)
    ? raw.stickers
        .map((item) => normalizeChatSticker({ ...item, packId: item?.packId || id }))
        .filter((item): item is IChatSticker => item !== null)
    : [];
  if (stickers.length === 0) {
    return null;
  }
  const iconUrl = resolveMediaUrl(raw.iconUrl) || stickers[0].url;
  return {
    id,
    name: name || id,
    iconUrl,
    stickers,
  };
}

export async function getChatStickers(): Promise<IChatStickerCatalogResponse> {
  const raw = await apiRequest<Partial<IChatStickerCatalogResponse>>(
    `${API_ENDPOINTS.CHAT}/stickers`,
    { method: 'GET', token: null },
  );
  const packs = Array.isArray(raw?.packs)
    ? raw.packs
        .map((pack) => normalizeChatStickerPack(pack))
        .filter((pack): pack is IChatStickerPack => pack !== null)
    : [];
  return { packs };
}

export function normalizeChatReplyAttachmentPreview(
  raw: Partial<IChatReplyAttachmentPreview> | null | undefined,
): IChatReplyAttachmentPreview | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const downloadUrl = typeof raw.downloadUrl === 'string' ? raw.downloadUrl.trim() : '';
  if (!id && !downloadUrl) {
    return null;
  }
  const mimeType =
    typeof raw.mimeType === 'string' && raw.mimeType.trim()
      ? raw.mimeType.trim()
      : 'application/octet-stream';
  return {
    id,
    fileName: typeof raw.fileName === 'string' && raw.fileName.trim() ? raw.fileName.trim() : 'file',
    mimeType,
    kind: normalizeChatAttachmentKind(raw.kind, mimeType),
    downloadUrl: downloadUrl || (id ? `${API_ENDPOINTS.CHAT}/attachments/${id}/download` : ''),
  };
}

export function normalizeChatReplyPreview(
  raw: Partial<IChatReplyPreview> | null | undefined,
): IChatReplyPreview | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!id) {
    return null;
  }
  const sticker = normalizeChatSticker(raw.sticker);
  const sharedPostTitle =
    typeof raw.sharedPostTitle === 'string' && raw.sharedPostTitle.trim().length > 0
      ? raw.sharedPostTitle.trim()
      : null;
  const firstAttachment = normalizeChatReplyAttachmentPreview(raw.firstAttachment);
  const rawAttachmentCount =
    typeof raw.attachmentCount === 'number' && Number.isFinite(raw.attachmentCount) && raw.attachmentCount > 0
      ? Math.floor(raw.attachmentCount)
      : firstAttachment
        ? 1
        : 0;

  return {
    id,
    sender: normalizeChatUser(raw.sender),
    content: typeof raw.content === 'string' ? raw.content : '',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    ...(sticker ? { sticker } : {}),
    ...(sharedPostTitle ? { sharedPostTitle } : {}),
    ...(rawAttachmentCount > 0 ? { attachmentCount: rawAttachmentCount } : {}),
    ...(firstAttachment ? { firstAttachment } : {}),
  };
}

export function normalizeChatMessage(
  raw: Partial<IChatMessage> | null | undefined,
): IChatMessage {
  const attachments = Array.isArray(raw?.attachments)
    ? raw.attachments
        .map((att) => normalizeChatAttachment(att))
        .filter((att): att is IChatAttachment => att !== null)
    : [];
  const reactions = normalizeChatReactions(raw?.reactions);
  const sticker = normalizeChatSticker(raw?.sticker);
  const replyTo = normalizeChatReplyPreview(raw?.replyTo);
  const rawReplyToMessageId =
    typeof raw?.replyToMessageId === 'string' && raw.replyToMessageId.trim().length > 0
      ? raw.replyToMessageId.trim()
      : replyTo?.id ?? '';

  return {
    id: typeof raw?.id === 'string' ? raw.id : '',
    conversationId: typeof raw?.conversationId === 'string' ? raw.conversationId : '',
    sender: normalizeChatUser(raw?.sender),
    content: typeof raw?.content === 'string' ? raw.content : '',
    sharedPost: normalizeSharedPost(raw?.sharedPost),
    ...(attachments.length > 0 ? { attachments } : {}),
    ...(reactions.length > 0 ? { reactions } : {}),
    ...(sticker ? { sticker } : {}),
    ...(rawReplyToMessageId ? { replyToMessageId: rawReplyToMessageId } : {}),
    ...(replyTo ? { replyTo } : {}),
    createdAt: typeof raw?.createdAt === 'string' ? raw.createdAt : '',
  };
}

export function normalizeChatConversation(
  raw: Partial<IChatConversation> | null | undefined,
): IChatConversation {
  const kind = raw?.kind === 'group' ? 'group' : 'direct';
  const members = Array.isArray(raw?.members)
    ? raw.members.map((m) => normalizeChatParticipant(m))
    : [];
  const peerUser = raw?.peerUser ? normalizeChatUser(raw.peerUser) : null;
  const fallbackTitle =
    kind === 'direct' ? peerUser?.fullName || peerUser?.username || '' : '';
  const resolvedAvatarUrl = resolveMediaUrl(raw?.avatarUrl);

  return {
    id: typeof raw?.id === 'string' ? raw.id : '',
    kind,
    title: typeof raw?.title === 'string' && raw.title.trim() ? raw.title : fallbackTitle,
    ...(resolvedAvatarUrl
      ? { avatarUrl: resolvedAvatarUrl }
      : raw?.avatarUrl === null
        ? { avatarUrl: null }
        : {}),
    peerUser,
    members,
    memberCount:
      typeof raw?.memberCount === 'number' && Number.isFinite(raw.memberCount)
        ? raw.memberCount
        : members.length,
    unreadCount:
      typeof raw?.unreadCount === 'number' && Number.isFinite(raw.unreadCount)
        ? Math.max(0, raw.unreadCount)
        : 0,
    lastMessagePreview:
      typeof raw?.lastMessagePreview === 'string' ? raw.lastMessagePreview : '',
    lastMessageSenderId:
      typeof raw?.lastMessageSenderId === 'string' && raw.lastMessageSenderId
        ? raw.lastMessageSenderId
        : null,
    lastMessageAt: typeof raw?.lastMessageAt === 'string' ? raw.lastMessageAt : '',
    createdAt: typeof raw?.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

export async function getChatUsers(
  query = '',
  limit = 20,
  token?: string,
): Promise<IChatUsersResponse> {
  const q = encodeURIComponent(query.trim());
  const raw = await apiRequest<Partial<IChatUsersResponse>>(
    `${API_ENDPOINTS.CHAT}/users?q=${q}&limit=${encodeURIComponent(String(limit))}`,
    { method: 'GET', token, cache: 'no-store' },
  );
  return {
    users: Array.isArray(raw?.users) ? raw.users.map((u) => normalizeChatUser(u)) : [],
  };
}

export async function getChatConversations(
  limit = 50,
  token?: string,
): Promise<IChatConversationsResponse> {
  const raw = await apiRequest<Partial<IChatConversationsResponse>>(
    `${API_ENDPOINTS.CHAT}/conversations?limit=${encodeURIComponent(String(limit))}`,
    { method: 'GET', token, cache: 'no-store' },
  );
  const conversations = Array.isArray(raw?.conversations)
    ? raw.conversations.map((c) => normalizeChatConversation(c))
    : [];
  const totalUnread =
    typeof raw?.totalUnread === 'number' && Number.isFinite(raw.totalUnread)
      ? Math.max(0, raw.totalUnread)
      : conversations.reduce((sum, item) => sum + item.unreadCount, 0);

  return {
    totalUnread,
    conversations,
  };
}

export async function openDirectChat(
  payload: { recipientUserId?: string; recipientUsername?: string },
  token?: string,
): Promise<IChatConversationResponse> {
  const raw = await apiRequest<Partial<IChatConversationResponse>>(
    `${API_ENDPOINTS.CHAT}/direct`,
    {
      method: 'POST',
      body: payload,
      token,
    },
  );
  return {
    conversation: normalizeChatConversation(raw?.conversation),
  };
}

export const createDirectConversation = openDirectChat;

export async function createGroupChat(
  title: string,
  memberIds: string[],
  token?: string,
): Promise<IChatConversationResponse> {
  const raw = await apiRequest<Partial<IChatConversationResponse>>(
    `${API_ENDPOINTS.CHAT}/groups`,
    {
      method: 'POST',
      body: { title, memberIds },
      token,
    },
  );
  return {
    conversation: normalizeChatConversation(raw?.conversation),
  };
}

export const MAX_GROUP_AVATAR_BYTES = 5 * 1024 * 1024;
export const MAX_MEMBER_NICKNAME_LENGTH = 64;
export const ALLOWED_GROUP_AVATAR_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif';

export interface GroupAvatarUploadResult {
  cancelled: boolean;
  ok: boolean;
  conversation?: IChatConversation;
  status?: number;
  error?: string;
}

export async function pickAndUploadGroupAvatar(
  conversationId: string,
  token?: string,
): Promise<GroupAvatarUploadResult> {
  const cleanId = typeof conversationId === 'string' ? conversationId.trim() : '';
  if (!cleanId) {
    return { cancelled: false, ok: false, error: 'invalid_conversation' };
  }
  const apiBase = getEffectiveApiBaseUrl();
  const uploadUrl = `${apiBase}${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(cleanId)}/avatar`;
  const result = await pickAndUploadFile({
    uploadUrl,
    token,
    fieldName: 'file',
    accept: ALLOWED_GROUP_AVATAR_ACCEPT,
    maxSizeBytes: MAX_GROUP_AVATAR_BYTES,
  });

  if (result.cancelled) {
    return { cancelled: true, ok: false };
  }
  if (!result.ok) {
    const bodyObj =
      result.body && typeof result.body === 'object'
        ? (result.body as Record<string, unknown>)
        : null;
    const serverMessage =
      (typeof bodyObj?.message === 'string' && bodyObj.message.trim()) ||
      (typeof bodyObj?.error === 'string' && bodyObj.error.trim()) ||
      '';
    return {
      cancelled: false,
      ok: false,
      status: result.status,
      error: result.error || serverMessage || 'upload_failed',
    };
  }
  const bodyObj =
    result.body && typeof result.body === 'object'
      ? (result.body as Record<string, unknown>)
      : null;
  const rawConv =
    bodyObj?.conversation && typeof bodyObj.conversation === 'object'
      ? (bodyObj.conversation as Partial<IChatConversation>)
      : null;
  if (!rawConv) {
    return {
      cancelled: false,
      ok: false,
      status: result.status,
      error: 'invalid_response',
    };
  }
  return {
    cancelled: false,
    ok: true,
    status: result.status,
    conversation: normalizeChatConversation(rawConv),
  };
}

export async function removeGroupAvatar(
  conversationId: string,
  token?: string,
): Promise<IChatConversationResponse> {
  const raw = await apiRequest<Partial<IChatConversationResponse>>(
    `${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(conversationId)}/avatar`,
    {
      method: 'DELETE',
      token,
    },
  );
  return {
    conversation: normalizeChatConversation(raw?.conversation),
  };
}

export async function updateGroupMemberNickname(
  conversationId: string,
  memberId: string,
  nickname: string | null,
  token?: string,
): Promise<IChatConversationResponse> {
  const cleaned =
    typeof nickname === 'string'
      ? nickname.replace(CONTROL_CHAR_REGEX, '').trim().slice(0, MAX_MEMBER_NICKNAME_LENGTH)
      : '';
  const raw = await apiRequest<Partial<IChatConversationResponse>>(
    `${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(conversationId)}/members/${encodeURIComponent(memberId)}/nickname`,
    {
      method: 'PATCH',
      body: { nickname: cleaned.length > 0 ? cleaned : null },
      token,
    },
  );
  return {
    conversation: normalizeChatConversation(raw?.conversation),
  };
}

export async function addGroupMembers(
  conversationId: string,
  memberIds: string[],
  token?: string,
): Promise<IChatConversationResponse> {
  const raw = await apiRequest<Partial<IChatConversationResponse>>(
    `${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(conversationId)}/members`,
    {
      method: 'POST',
      body: { memberIds },
      token,
    },
  );
  return {
    conversation: normalizeChatConversation(raw?.conversation),
  };
}

export async function getChatMessages(
  conversationId: string,
  limit = 50,
  token?: string,
): Promise<IChatMessagesResponse> {
  const raw = await apiRequest<Partial<IChatMessagesResponse>>(
    `${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(conversationId)}/messages?limit=${encodeURIComponent(String(limit))}`,
    { method: 'GET', token, cache: 'no-store' },
  );
  return {
    conversation: normalizeChatConversation(raw?.conversation),
    messages: Array.isArray(raw?.messages)
      ? raw.messages.map((m) => normalizeChatMessage(m))
      : [],
  };
}

export async function sendChatMessage(
  conversationId: string,
  payload: ISendChatMessagePayload,
  token?: string,
): Promise<ISendChatMessageResponse> {
  const body: Record<string, string> = {};
  if (typeof payload.content === 'string' && payload.content.trim().length > 0) {
    body.content = payload.content.trim();
  }
  if (typeof payload.sharedPostRef === 'string' && payload.sharedPostRef.trim().length > 0) {
    body.sharedPostRef = payload.sharedPostRef.trim();
  }
  if (typeof payload.stickerPackId === 'string' && payload.stickerPackId.trim().length > 0) {
    body.stickerPackId = payload.stickerPackId.trim();
  }
  if (typeof payload.stickerId === 'string' && payload.stickerId.trim().length > 0) {
    body.stickerId = payload.stickerId.trim();
  }
  if (typeof payload.replyToMessageId === 'string' && payload.replyToMessageId.trim().length > 0) {
    body.replyToMessageId = payload.replyToMessageId.trim();
  }
  const raw = await apiRequest<Partial<ISendChatMessageResponse>>(
    `${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: 'POST',
      body,
      token,
    },
  );
  return {
    message: normalizeChatMessage(raw?.message),
    conversation: normalizeChatConversation(raw?.conversation),
  };
}

export async function forwardPostToChat(
  payload: ForwardPostPayload,
  token?: string,
): Promise<ForwardPostResponse> {
  const raw = await apiRequest<Partial<ForwardPostResponse>>(
    `${API_ENDPOINTS.CHAT}/forward-post`,
    {
      method: 'POST',
      body: payload,
      token,
    },
  );
  const conversations = Array.isArray(raw?.conversations)
    ? raw.conversations.map((c) => normalizeChatConversation(c))
    : [];
  const messages = Array.isArray(raw?.messages)
    ? raw.messages.map((m) => normalizeChatMessage(m))
    : [];

  return {
    forwardedCount:
      typeof raw?.forwardedCount === 'number' && Number.isFinite(raw.forwardedCount)
        ? raw.forwardedCount
        : messages.length,
    conversations,
    messages,
  };
}

export async function markChatConversationRead(
  conversationId: string,
  token?: string,
): Promise<IChatReadResponse> {
  const raw = await apiRequest<Partial<IChatReadResponse>>(
    `${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(conversationId)}/read`,
    {
      method: 'POST',
      token,
    },
  );
  return {
    conversationId:
      typeof raw?.conversationId === 'string' ? raw.conversationId : conversationId,
    unreadCount:
      typeof raw?.unreadCount === 'number' && Number.isFinite(raw.unreadCount)
        ? raw.unreadCount
        : 0,
    totalUnread:
      typeof raw?.totalUnread === 'number' && Number.isFinite(raw.totalUnread)
        ? Math.max(0, raw.totalUnread)
        : 0,
  };
}

export async function toggleChatMessageReaction(
  messageId: string,
  emoji: string,
  token?: string,
): Promise<IChatReactionToggleResponse> {
  const cleanEmoji = typeof emoji === 'string' ? emoji.trim() : '';
  const raw = await apiRequest<Partial<IChatReactionToggleResponse>>(
    `${API_ENDPOINTS.CHAT}/messages/${encodeURIComponent(messageId)}/reactions`,
    {
      method: 'POST',
      body: { emoji: cleanEmoji },
      token,
    },
  );
  return {
    conversationId: typeof raw?.conversationId === 'string' ? raw.conversationId : '',
    messageId: typeof raw?.messageId === 'string' ? raw.messageId : messageId,
    emoji: typeof raw?.emoji === 'string' ? raw.emoji : cleanEmoji,
    reacted: Boolean(raw?.reacted),
    reactions: normalizeChatReactions(raw?.reactions),
  };
}

let fileBridgeRequestSeq = 0;
const FILE_BRIDGE_UPLOAD_TIMEOUT_MS = 300_000;
const FILE_BRIDGE_DOWNLOAD_TIMEOUT_MS = 30_000;

function unwrapBridgePayload(raw: unknown): Record<string, unknown> | null {
  let candidate = Array.isArray(raw) ? raw[0] : raw;
  if (typeof candidate === 'string' && candidate.trim().length > 0) {
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return null;
    }
  }
  return candidate && typeof candidate === 'object' ? (candidate as Record<string, unknown>) : null;
}

export function pickAndUploadFile(
  req: Omit<FilePickAndUploadRequest, 'requestId'> & { requestId?: string },
): Promise<FilePickAndUploadResult> {
  const requestId =
    typeof req.requestId === 'string' && req.requestId.trim().length > 0
      ? req.requestId.trim()
      : `fup-${Date.now()}-${++fileBridgeRequestSeq}`;
  const effectiveToken = req.token !== undefined ? req.token : (currentAuthToken ?? undefined);
  const fullRequest: FilePickAndUploadRequest = {
    requestId,
    uploadUrl: req.uploadUrl,
    ...(effectiveToken ? { token: effectiveToken } : {}),
    fieldName: req.fieldName || 'file',
    accept: req.accept || '*/*',
    maxSizeBytes: req.maxSizeBytes,
    ...(req.extraFields ? { extraFields: req.extraFields } : {}),
  };

  const bridge = getNativeModulesRuntime()?.bridge;
  if (bridge && typeof bridge.call === 'function') {
    return new Promise<FilePickAndUploadResult>((resolve) => {
      let settled = false;
      const finish = (result: FilePickAndUploadResult) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(result);
      };

      const timer = setTimeout(() => {
        finish({
          requestId,
          cancelled: false,
          ok: false,
          error: 'timeout',
        });
      }, FILE_BRIDGE_UPLOAD_TIMEOUT_MS);

      try {
        bridge.call?.(
          'file.pickAndUpload',
          fullRequest as unknown as Record<string, unknown>,
          (raw: unknown) => {
            const rec = unwrapBridgePayload(raw);
            if (!rec) {
              finish({
                requestId,
                cancelled: false,
                ok: false,
                error: 'invalid_result',
              });
              return;
            }
            const cancelled = Boolean(rec.cancelled);
            const ok = !cancelled && Boolean(rec.ok);
            finish({
              requestId:
                typeof rec.requestId === 'string' && rec.requestId.trim().length > 0
                  ? rec.requestId.trim()
                  : requestId,
              cancelled,
              ok,
              ...(typeof rec.status === 'number' && Number.isFinite(rec.status)
                ? { status: rec.status }
                : {}),
              ...(typeof rec.error === 'string' && rec.error.trim().length > 0
                ? { error: rec.error.trim() }
                : {}),
              ...(typeof rec.fileName === 'string' && rec.fileName.trim().length > 0
                ? { fileName: rec.fileName.trim() }
                : {}),
              ...(typeof rec.mimeType === 'string' && rec.mimeType.trim().length > 0
                ? { mimeType: rec.mimeType.trim() }
                : {}),
              ...(typeof rec.sizeBytes === 'number' && Number.isFinite(rec.sizeBytes)
                ? { sizeBytes: rec.sizeBytes }
                : {}),
              ...(rec.body !== undefined ? { body: rec.body } : {}),
            });
          },
        );
      } catch {
        finish({
          requestId,
          cancelled: false,
          ok: false,
          error: 'bridge_error',
        });
      }
    });
  }

  return Promise.resolve({
    requestId,
    cancelled: false,
    ok: false,
    error: 'bridge_unavailable',
  });
}

export function downloadFile(req: FileDownloadRequest): Promise<FileDownloadResult> {
  const cleanedUrl = typeof req.url === 'string' ? req.url.replace(CONTROL_CHAR_REGEX, '').trim() : '';
  if (!cleanedUrl || isDangerousMediaScheme(cleanedUrl)) {
    return Promise.resolve({ ok: false, error: 'invalid_url' });
  }
  const absoluteUrl = cleanedUrl.startsWith('/')
    ? `${getEffectiveApiBaseUrl()}${cleanedUrl}`
    : cleanedUrl;
  const effectiveToken = req.token !== undefined ? req.token : (currentAuthToken ?? undefined);
  const payload: FileDownloadRequest = {
    url: absoluteUrl,
    filename: req.filename || 'download',
    ...(req.mimeType ? { mimeType: req.mimeType } : {}),
    ...(effectiveToken ? { token: effectiveToken } : {}),
  };

  const bridge = getNativeModulesRuntime()?.bridge;
  if (bridge && typeof bridge.call === 'function') {
    return new Promise<FileDownloadResult>((resolve) => {
      let settled = false;
      const finish = (result: FileDownloadResult) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(result);
      };

      const timer = setTimeout(() => {
        finish({ ok: false, error: 'timeout' });
      }, FILE_BRIDGE_DOWNLOAD_TIMEOUT_MS);

      try {
        bridge.call?.(
          'file.download',
          payload as unknown as Record<string, unknown>,
          (raw: unknown) => {
            const rec = unwrapBridgePayload(raw);
            if (!rec) {
              finish({ ok: false, error: 'invalid_result' });
              return;
            }
            const ok = Boolean(rec.ok);
            const error =
              typeof rec.error === 'string' && rec.error.trim().length > 0
                ? rec.error.trim()
                : undefined;
            finish({ ok, ...(error ? { error } : {}) });
          },
        );
      } catch {
        finish({ ok: false, error: 'bridge_error' });
      }
    });
  }

  return Promise.resolve({ ok: false, error: 'bridge_unavailable' });
}

const MEDIA_VIEWER_BRIDGE_TIMEOUT_MS = 10_000;

export function openMediaViewer(req: OpenMediaViewerRequest): Promise<OpenMediaViewerResult> {
  if (!Array.isArray(req.items) || req.items.length === 0) {
    return Promise.resolve({ ok: false, error: 'empty_items' });
  }

  const effectiveBase = getEffectiveApiBaseUrl();
  const normalizedItems: MediaViewerItem[] = [];
  const rawInitialIndex = Number.isFinite(req.initialIndex) ? Math.floor(req.initialIndex) : 0;
  const clampedRawIndex = Math.max(0, Math.min(rawInitialIndex, req.items.length - 1));
  let mappedInitialIndex: number | null = null;

  for (let i = 0; i < req.items.length; i += 1) {
    const item = req.items[i];
    if (!item || (item.kind !== 'image' && item.kind !== 'video')) {
      continue;
    }
    const cleanInline =
      typeof item.inlineUrl === 'string'
        ? item.inlineUrl.replace(CONTROL_CHAR_REGEX, '').trim()
        : '';
    const cleanDownload =
      typeof item.downloadUrl === 'string'
        ? item.downloadUrl.replace(CONTROL_CHAR_REGEX, '').trim()
        : '';
    if (
      !cleanInline ||
      !cleanDownload ||
      isDangerousMediaScheme(cleanInline) ||
      isDangerousMediaScheme(cleanDownload)
    ) {
      continue;
    }
    const resolvedInline = cleanInline.startsWith('/')
      ? `${effectiveBase}${cleanInline}`
      : cleanInline;
    const resolvedDownload = cleanDownload.startsWith('/')
      ? `${effectiveBase}${cleanDownload}`
      : cleanDownload;
    const effectiveToken =
      item.token !== undefined ? item.token : (currentAuthToken ?? undefined);

    if (i === clampedRawIndex) {
      mappedInitialIndex = normalizedItems.length;
    }

    normalizedItems.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `media-${i}`,
      kind: item.kind,
      inlineUrl: resolvedInline,
      downloadUrl: resolvedDownload,
      fileName:
        typeof item.fileName === 'string' && item.fileName.trim() ? item.fileName.trim() : 'media',
      mimeType:
        typeof item.mimeType === 'string' && item.mimeType.trim()
          ? item.mimeType.trim()
          : item.kind === 'video'
            ? 'video/mp4'
            : 'image/jpeg',
      sizeBytes:
        typeof item.sizeBytes === 'number' && Number.isFinite(item.sizeBytes) && item.sizeBytes >= 0
          ? Math.floor(item.sizeBytes)
          : 0,
      ...(effectiveToken ? { token: effectiveToken } : {}),
    });
  }

  if (normalizedItems.length === 0) {
    return Promise.resolve({ ok: false, error: 'invalid_media' });
  }

  const fallbackIndex = mappedInitialIndex ?? rawInitialIndex;
  const clampedIndex = Math.max(0, Math.min(fallbackIndex, normalizedItems.length - 1));
  const payload: OpenMediaViewerRequest = {
    items: normalizedItems,
    initialIndex: clampedIndex,
    ...(req.locale ? { locale: req.locale } : {}),
  };

  const bridge = getNativeModulesRuntime()?.bridge;
  if (bridge && typeof bridge.call === 'function') {
    return new Promise<OpenMediaViewerResult>((resolve) => {
      let settled = false;
      const finish = (result: OpenMediaViewerResult) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(result);
      };

      const timer = setTimeout(() => {
        finish({ ok: false, error: 'timeout' });
      }, MEDIA_VIEWER_BRIDGE_TIMEOUT_MS);

      try {
        bridge.call?.(
          'media.openViewer',
          payload as unknown as Record<string, unknown>,
          (raw: unknown) => {
            const rec = unwrapBridgePayload(raw);
            if (!rec) {
              finish({ ok: false, error: 'invalid_result' });
              return;
            }
            const ok = Boolean(rec.ok);
            const error =
              typeof rec.error === 'string' && rec.error.trim().length > 0
                ? rec.error.trim()
                : undefined;
            finish({ ok, ...(error ? { error } : {}) });
          },
        );
      } catch {
        finish({ ok: false, error: 'bridge_error' });
      }
    });
  }

  return Promise.resolve({ ok: false, error: 'bridge_unavailable' });
}

export async function sendPresenceHeartbeat(
  sessionId: string,
  active: boolean,
  token?: string,
  options?: { keepalive?: boolean; client?: PresenceClientKind },
): Promise<IChatPresenceHeartbeatResponse> {
  const cleanSessionId = typeof sessionId === 'string' ? sessionId.trim().slice(0, 64) : '';
  const client: PresenceClientKind = options?.client ?? 'mobile';
  const keepalive = options?.keepalive ?? !active;
  const raw = await apiRequest<Partial<IChatPresenceHeartbeatResponse>>(
    `${API_ENDPOINTS.CHAT}/presence/heartbeat`,
    {
      method: 'POST',
      body: {
        sessionId: cleanSessionId,
        client,
        active: Boolean(active),
      },
      token,
      timeoutMs: keepalive ? 5_000 : DEFAULT_REQUEST_TIMEOUT_MS,
      keepalive,
    },
  );
  return {
    ok: raw?.ok !== false,
    userId: typeof raw?.userId === 'string' ? raw.userId : '',
    isOnline: Boolean(raw?.isOnline),
    onlineClients: normalizeOnlineClients(raw?.onlineClients),
    lastSeenAt:
      typeof raw?.lastSeenAt === 'string' && raw.lastSeenAt.trim().length > 0
        ? raw.lastSeenAt.trim()
        : null,
  };
}

export async function fetchChatPresence(
  userIds?: string[],
  token?: string,
): Promise<IChatPresenceMapResponse> {
  const cleanedIds = Array.isArray(userIds)
    ? Array.from(
        new Set(
          userIds
            .map((id) => (typeof id === 'string' ? id.trim() : ''))
            .filter((id) => id.length > 0),
        ),
      ).slice(0, 100)
    : [];
  const query =
    cleanedIds.length > 0 ? `?userIds=${encodeURIComponent(cleanedIds.join(','))}` : '';
  const raw = await apiRequest<Partial<IChatPresenceMapResponse>>(
    `${API_ENDPOINTS.CHAT}/presence${query}`,
    { method: 'GET', token, cache: 'no-store' },
  );
  const presence: Record<string, IChatUserPresence> = {};
  if (raw?.presence && typeof raw.presence === 'object') {
    for (const [key, entry] of Object.entries(raw.presence)) {
      const normalized = normalizeChatUserPresence(entry, key);
      if (normalized && normalized.userId) {
        presence[normalized.userId] = normalized;
      }
    }
  }
  return { presence };
}

export function getChatStreamUrl(
  token: string,
  options?: { presence?: 'active' | 'background'; sessionId?: string },
): string {
  const params = [`token=${encodeURIComponent(token)}`];
  const presence = options?.presence ?? 'active';
  if (presence) {
    params.push(`presence=${encodeURIComponent(presence)}`);
  }
  if (typeof options?.sessionId === 'string' && options.sessionId.trim().length > 0) {
    params.push(`sessionId=${encodeURIComponent(options.sessionId.trim().slice(0, 64))}`);
  }
  return `${getApiBaseUrl()}${API_ENDPOINTS.CHAT}/stream?${params.join('&')}`;
}

function normalizeCallStatus(raw: unknown): CallStatus {
  if (
    raw === 'ringing' ||
    raw === 'active' ||
    raw === 'ended' ||
    raw === 'missed' ||
    raw === 'declined'
  ) {
    return raw;
  }
  return 'ended';
}

function normalizeCallType(raw: unknown): CallType {
  return raw === 'video' ? 'video' : 'audio';
}

function normalizeCallParticipantState(raw: unknown): CallParticipantState {
  if (
    raw === 'invited' ||
    raw === 'joined' ||
    raw === 'left' ||
    raw === 'declined' ||
    raw === 'missed'
  ) {
    return raw;
  }
  return 'invited';
}

function normalizeCallInitiator(
  raw: Partial<ICallInitiator> | null | undefined,
): ICallInitiator {
  return {
    id: typeof raw?.id === 'string' ? raw.id : '',
    username: typeof raw?.username === 'string' ? raw.username : 'unknown',
    fullName: typeof raw?.fullName === 'string' ? raw.fullName : '',
    avatarUrl: resolveMediaUrl(raw?.avatarUrl),
  };
}

export function normalizeCallParticipant(
  raw: Partial<ICallParticipant> | null | undefined,
): ICallParticipant {
  const joinedAt =
    typeof raw?.joinedAt === 'string' && raw.joinedAt.trim().length > 0 ? raw.joinedAt : null;
  const leftAt =
    typeof raw?.leftAt === 'string' && raw.leftAt.trim().length > 0 ? raw.leftAt : null;
  return {
    userId: typeof raw?.userId === 'string' ? raw.userId : '',
    username: typeof raw?.username === 'string' ? raw.username : 'unknown',
    fullName: typeof raw?.fullName === 'string' ? raw.fullName : '',
    avatarUrl: resolveMediaUrl(raw?.avatarUrl),
    state: normalizeCallParticipantState(raw?.state),
    ...(joinedAt ? { joinedAt } : {}),
    ...(leftAt ? { leftAt } : {}),
  };
}

export function normalizeChatCall(
  raw: Partial<IChatCall> | null | undefined,
): IChatCall {
  const participants = Array.isArray(raw?.participants)
    ? raw.participants.map((p) => normalizeCallParticipant(p))
    : [];
  const joinedCount = participants.filter((p) => p.state === 'joined').length;
  const activeParticipantCount =
    typeof raw?.activeParticipantCount === 'number' && Number.isFinite(raw.activeParticipantCount)
      ? Math.max(0, raw.activeParticipantCount)
      : joinedCount;
  const answeredAt =
    typeof raw?.answeredAt === 'string' && raw.answeredAt.trim().length > 0
      ? raw.answeredAt
      : null;
  const endedAt =
    typeof raw?.endedAt === 'string' && raw.endedAt.trim().length > 0 ? raw.endedAt : null;
  const endReason =
    typeof raw?.endReason === 'string' && raw.endReason.trim().length > 0 ? raw.endReason : null;

  return {
    id: typeof raw?.id === 'string' ? raw.id : '',
    conversationId: typeof raw?.conversationId === 'string' ? raw.conversationId : '',
    conversationKind: raw?.conversationKind === 'group' ? 'group' : 'direct',
    conversationTitle: typeof raw?.conversationTitle === 'string' ? raw.conversationTitle : '',
    roomName: typeof raw?.roomName === 'string' ? raw.roomName : '',
    callType: normalizeCallType(raw?.callType),
    status: normalizeCallStatus(raw?.status),
    initiator: normalizeCallInitiator(raw?.initiator),
    participants,
    activeParticipantCount,
    startedAt: typeof raw?.startedAt === 'string' ? raw.startedAt : '',
    ...(answeredAt ? { answeredAt } : {}),
    ...(endedAt ? { endedAt } : {}),
    ...(endReason ? { endReason } : {}),
  };
}

function normalizeCallTokenResponse(
  raw: Partial<ICallTokenResponse> | null | undefined,
): ICallTokenResponse {
  const call = normalizeChatCall(raw?.call);
  return {
    call,
    livekitUrl: typeof raw?.livekitUrl === 'string' ? raw.livekitUrl.trim() : '',
    token: typeof raw?.token === 'string' ? raw.token : '',
    roomName: typeof raw?.roomName === 'string' && raw.roomName ? raw.roomName : call.roomName,
    identity: typeof raw?.identity === 'string' ? raw.identity : '',
    joinedExisting: Boolean(raw?.joinedExisting),
  };
}

export async function getCallConfig(token?: string): Promise<ICallConfigResponse> {
  const raw = await apiRequest<Partial<ICallConfigResponse>>(
    `${API_ENDPOINTS.CHAT}/calls/config`,
    { method: 'GET', token, cache: 'no-store' },
  );
  const configured = Boolean(raw?.configured);
  const livekitUrl =
    typeof raw?.livekitUrl === 'string' && raw.livekitUrl.trim().length > 0
      ? raw.livekitUrl.trim()
      : undefined;
  return {
    configured,
    ...(livekitUrl ? { livekitUrl } : {}),
  };
}

export async function listActiveCalls(token?: string): Promise<IActiveCallsResponse> {
  const raw = await apiRequest<Partial<IActiveCallsResponse>>(
    `${API_ENDPOINTS.CHAT}/calls/active`,
    { method: 'GET', token, cache: 'no-store' },
  );
  const calls = Array.isArray(raw?.calls)
    ? raw.calls.map((c) => normalizeChatCall(c)).filter((c) => Boolean(c.id))
    : [];
  return { calls };
}

export async function getConversationActiveCall(
  conversationId: string,
  token?: string,
): Promise<IConversationActiveCallResponse> {
  const raw = await apiRequest<Partial<IConversationActiveCallResponse>>(
    `${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(conversationId)}/call/active`,
    { method: 'GET', token, cache: 'no-store' },
  );
  const normalized = raw?.call ? normalizeChatCall(raw.call) : null;
  return {
    call: normalized && normalized.id ? normalized : null,
  };
}

export async function startConversationCall(
  conversationId: string,
  callType: CallType = 'audio',
  token?: string,
): Promise<ICallTokenResponse> {
  const raw = await apiRequest<Partial<ICallTokenResponse>>(
    `${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(conversationId)}/call/start`,
    {
      method: 'POST',
      body: { callType },
      token,
    },
  );
  return normalizeCallTokenResponse(raw);
}

export async function joinChatCall(
  callId: string,
  token?: string,
): Promise<ICallTokenResponse> {
  const raw = await apiRequest<Partial<ICallTokenResponse>>(
    `${API_ENDPOINTS.CHAT}/calls/${encodeURIComponent(callId)}/join`,
    {
      method: 'POST',
      token,
    },
  );
  return normalizeCallTokenResponse(raw);
}

export async function declineChatCall(
  callId: string,
  token?: string,
): Promise<ICallMutationResponse> {
  const raw = await apiRequest<Partial<ICallMutationResponse>>(
    `${API_ENDPOINTS.CHAT}/calls/${encodeURIComponent(callId)}/decline`,
    {
      method: 'POST',
      token,
    },
  );
  return {
    call: normalizeChatCall(raw?.call),
  };
}

export async function leaveChatCall(
  callId: string,
  token?: string,
): Promise<ICallMutationResponse> {
  const raw = await apiRequest<Partial<ICallMutationResponse>>(
    `${API_ENDPOINTS.CHAT}/calls/${encodeURIComponent(callId)}/leave`,
    {
      method: 'POST',
      token,
    },
  );
  return {
    call: normalizeChatCall(raw?.call),
  };
}

export async function endChatCall(
  callId: string,
  token?: string,
): Promise<ICallMutationResponse> {
  const raw = await apiRequest<Partial<ICallMutationResponse>>(
    `${API_ENDPOINTS.CHAT}/calls/${encodeURIComponent(callId)}/end`,
    {
      method: 'POST',
      token,
    },
  );
  return {
    call: normalizeChatCall(raw?.call),
  };
}

export type ChatStreamSubscription = (() => void) & {
  reconnect: () => void;
};

export function subscribeChatStream(
  token: string,
  onEvent: (payload: ChatStreamPayload) => void,
  onStatusChange?: (connected: boolean) => void,
  onConnected?: (totalUnread: number) => void,
  onResync?: () => void,
  streamOptions?: { presence?: 'active' | 'background'; sessionId?: string },
): ChatStreamSubscription {
  const trimmedToken = token.trim();
  if (!trimmedToken) {
    onStatusChange?.(false);
    return Object.assign(() => {}, { reconnect: () => {} });
  }

  let disposed = false;
  let es: EventSource | null = null;
  let isStreamOpen = false;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectAttempt = 0;
  let pollInFlight = false;
  let consecutiveErrors = 0;

  const knownConversations = new Map<string, string>();
  let lastTotalUnread = -1;

  const stopPolling = () => {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const clearReconnectTimer = () => {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const runChatPoll = async () => {
    if (disposed || pollInFlight) {
      return;
    }
    pollInFlight = true;
    try {
      const res = await getChatConversations(50, trimmedToken);
      if (disposed) {
        return;
      }
      onStatusChange?.(true);

      let emittedAny = false;
      for (const conv of res.conversations) {
        if (!conv.id) {
          continue;
        }
        const memberNickFingerprint = conv.members
          .map((m) => `${m.id}:${m.nickname ?? ''}:${m.isOnline ? 1 : 0}:${m.lastSeenAt ?? ''}`)
          .join(',');
        const peerPresenceFingerprint = conv.peerUser
          ? `${conv.peerUser.isOnline ? 1 : 0}:${conv.peerUser.lastSeenAt ?? ''}`
          : '';
        const fingerprint = `${conv.lastMessageAt}|${conv.updatedAt}|${conv.unreadCount}|${conv.lastMessagePreview}|${conv.memberCount}|${conv.title}|${conv.avatarUrl ?? ''}|${peerPresenceFingerprint}|${memberNickFingerprint}`;
        const prev = knownConversations.get(conv.id);
        if (prev !== fingerprint) {
          knownConversations.set(conv.id, fingerprint);
          emittedAny = true;
          onEvent({
            kind: prev === undefined ? 'conversation_created' : 'conversation_updated',
            totalUnread: res.totalUnread,
            conversation: conv,
            message: null,
            call: null,
            conversationId: conv.id,
            readerUserId: null,
            lastReadAt: null,
          });
        }
      }

      if (!emittedAny && lastTotalUnread !== res.totalUnread) {
        onEvent({
          kind: 'conversation_updated',
          totalUnread: res.totalUnread,
          conversation: null,
          message: null,
          call: null,
          conversationId: null,
          readerUserId: null,
          lastReadAt: null,
        });
      }
      lastTotalUnread = res.totalUnread;

      // Also resync active/incoming calls while SSE is degraded in fallback polling mode.
      onResync?.();
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 401) {
        disposed = true;
        stopPolling();
        clearReconnectTimer();
        closeEventSource();
      }
      if (!disposed) {
        onStatusChange?.(false);
      }
    } finally {
      pollInFlight = false;
    }
  };

  const startPolling = (immediate = false) => {
    if (disposed) {
      return;
    }
    if (pollTimer === null) {
      pollTimer = setInterval(() => {
        void runChatPoll();
      }, CHAT_POLL_INTERVAL_MS);
    }
    if (immediate) {
      void runChatPoll();
    }
  };

  const EventSourceCtor = resolveEventSource();

  const handleOpen = () => {
    if (disposed) {
      return;
    }
    isStreamOpen = true;
    consecutiveErrors = 0;
    reconnectAttempt = 0;
    clearReconnectTimer();
    stopPolling();
    onStatusChange?.(true);
  };

  const handleConnected = (event: Event) => {
    if (disposed) {
      return;
    }
    isStreamOpen = true;
    consecutiveErrors = 0;
    reconnectAttempt = 0;
    clearReconnectTimer();
    stopPolling();
    onStatusChange?.(true);
    const msg = event as MessageEvent;
    if (typeof msg.data === 'string' && msg.data) {
      try {
        const parsed = JSON.parse(msg.data) as { totalUnread?: number };
        if (typeof parsed?.totalUnread === 'number' && Number.isFinite(parsed.totalUnread)) {
          onConnected?.(Math.max(0, parsed.totalUnread));
        }
      } catch {
        // ignore malformed connected payload
      }
    }
  };

  const handleResync = () => {
    if (disposed) {
      return;
    }
    if (onResync) {
      onResync();
      return;
    }
    void runChatPoll();
  };

  const handlePresenceUpdated = (event: Event) => {
    if (disposed) {
      return;
    }
    const msg = event as MessageEvent;
    if (typeof msg.data !== 'string' || !msg.data) {
      return;
    }
    try {
      const parsed = JSON.parse(msg.data) as Partial<IChatUserPresence>;
      const normalized = normalizeChatUserPresence(parsed);
      if (!normalized) {
        return;
      }
      onEvent({
        kind: 'presence_updated',
        totalUnread: 0,
        conversation: null,
        message: null,
        call: null,
        conversationId: null,
        readerUserId: null,
        lastReadAt: null,
        userId: normalized.userId,
        isOnline: normalized.isOnline,
        onlineClients: normalized.onlineClients,
        lastSeenAt: normalized.lastSeenAt,
      });
    } catch {
      // ignore malformed presence SSE payloads
    }
  };

  const handleChat = (event: Event) => {
    if (disposed) {
      return;
    }
    const msg = event as MessageEvent;
    if (typeof msg.data !== 'string' || !msg.data) {
      return;
    }
    try {
      const parsed = JSON.parse(msg.data) as Partial<ChatStreamPayload>;
      if (!parsed || typeof parsed.kind !== 'string') {
        return;
      }
      if (parsed.kind === 'presence_updated') {
        const normalizedPresence = normalizeChatUserPresence({
          userId: typeof parsed.userId === 'string' ? parsed.userId : '',
          isOnline: Boolean(parsed.isOnline),
          onlineClients: Array.isArray(parsed.onlineClients) ? parsed.onlineClients : [],
          lastSeenAt: typeof parsed.lastSeenAt === 'string' ? parsed.lastSeenAt : null,
        });
        if (!normalizedPresence) {
          return;
        }
        onEvent({
          kind: 'presence_updated',
          totalUnread: 0,
          conversation: null,
          message: null,
          call: null,
          conversationId: null,
          readerUserId: null,
          lastReadAt: null,
          userId: normalizedPresence.userId,
          isOnline: normalizedPresence.isOnline,
          onlineClients: normalizedPresence.onlineClients,
          lastSeenAt: normalizedPresence.lastSeenAt,
        });
        return;
      }
      const normalizedCall = parsed.call ? normalizeChatCall(parsed.call) : null;
      const normalizedReactions =
        parsed.reactions !== undefined && parsed.reactions !== null
          ? normalizeChatReactions(parsed.reactions)
          : null;
      onEvent({
        kind: parsed.kind,
        totalUnread:
          typeof parsed.totalUnread === 'number' && Number.isFinite(parsed.totalUnread)
            ? Math.max(0, parsed.totalUnread)
            : 0,
        conversation: parsed.conversation
          ? normalizeChatConversation(parsed.conversation)
          : null,
        message: parsed.message ? normalizeChatMessage(parsed.message) : null,
        call: normalizedCall && normalizedCall.id ? normalizedCall : null,
        conversationId:
          typeof parsed.conversationId === 'string'
            ? parsed.conversationId
            : normalizedCall?.conversationId || null,
        readerUserId: typeof parsed.readerUserId === 'string' ? parsed.readerUserId : null,
        lastReadAt: typeof parsed.lastReadAt === 'string' ? parsed.lastReadAt : null,
        ...(typeof parsed.messageId === 'string' ? { messageId: parsed.messageId } : {}),
        ...(typeof parsed.actorUserId === 'string' ? { actorUserId: parsed.actorUserId } : {}),
        ...(typeof parsed.emoji === 'string' ? { emoji: parsed.emoji } : {}),
        ...(typeof parsed.reacted === 'boolean' ? { reacted: parsed.reacted } : {}),
        ...(normalizedReactions !== null ? { reactions: normalizedReactions } : {}),
      });
    } catch {
      // ignore malformed SSE payloads
    }
  };

  const closeEventSource = () => {
    isStreamOpen = false;
    if (!es) {
      return;
    }
    const activeEs = es;
    es = null;
    try {
      activeEs.onopen = null;
      activeEs.onerror = null;
      activeEs.removeEventListener('connected', handleConnected);
      activeEs.removeEventListener('chat', handleChat);
      activeEs.removeEventListener('presence_updated', handlePresenceUpdated);
      activeEs.removeEventListener('resync', handleResync);
      activeEs.close();
    } catch {
      // ignore close errors
    }
  };

  const scheduleReconnect = (immediate = false) => {
    if (disposed || !EventSourceCtor) {
      return;
    }
    if (immediate) {
      clearReconnectTimer();
      reconnectAttempt = 0;
      openEventSource();
      return;
    }
    if (reconnectTimer !== null) {
      return;
    }
    const delayMs = Math.min(
      CHAT_SSE_RECONNECT_BASE_MS * Math.pow(2, Math.min(reconnectAttempt, 4)),
      CHAT_SSE_RECONNECT_MAX_MS,
    );
    reconnectAttempt += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (!disposed) {
        openEventSource();
      }
    }, delayMs);
  };

  const handleError = () => {
    if (disposed) {
      return;
    }
    isStreamOpen = false;
    consecutiveErrors += 1;
    onStatusChange?.(false);
    if (isEventSourceClosed(es) || consecutiveErrors >= SSE_ERROR_FALLBACK_THRESHOLD) {
      closeEventSource();
      startPolling(true);
      scheduleReconnect(false);
    }
  };

  const openEventSource = () => {
    if (disposed || !EventSourceCtor) {
      return;
    }
    closeEventSource();
    try {
      const nextEs = new EventSourceCtor(getChatStreamUrl(trimmedToken, streamOptions));
      nextEs.onopen = handleOpen;
      nextEs.onerror = handleError;
      nextEs.addEventListener('connected', handleConnected);
      nextEs.addEventListener('chat', handleChat);
      nextEs.addEventListener('presence_updated', handlePresenceUpdated);
      nextEs.addEventListener('resync', handleResync);
      es = nextEs;
    } catch {
      onStatusChange?.(false);
      startPolling(true);
      scheduleReconnect(false);
    }
  };

  if (!EventSourceCtor) {
    onStatusChange?.(false);
    startPolling();
    const unsubNoEs = () => {
      disposed = true;
      stopPolling();
      clearReconnectTimer();
      onStatusChange?.(false);
    };
    return Object.assign(unsubNoEs, { reconnect: () => {} });
  }

  openEventSource();

  const unsubscribe = () => {
    disposed = true;
    stopPolling();
    clearReconnectTimer();
    closeEventSource();
    onStatusChange?.(false);
  };

  const reconnect = () => {
    if (disposed || !EventSourceCtor) {
      return;
    }
    const readyState = (es as { readyState?: unknown } | null)?.readyState;
    const isOpen =
      es !== null && (readyState === EVENT_SOURCE_OPEN || (readyState === undefined && isStreamOpen));
    if (isOpen) {
      return;
    }
    scheduleReconnect(true);
  };

  return Object.assign(unsubscribe, { reconnect });
}

export const subscribeChatEvents = subscribeChatStream;
