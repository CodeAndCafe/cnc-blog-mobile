import type {
  IAboutResponse,
  ICreatePostPayload,
  ICreatePostResponse,
  IDeletePostResponse,
  IHealthResponse,
  IMyPostsResponse,
  IPostAuthorProfile,
  IPostItem,
  IPostList,
  IPostTranslations,
  IUpdatePostPayload,
  IUpdatePostResponse,
  IUserProfile,
  LanguageCode,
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
  type PostCacheRefInput,
} from './postCache';
import {
  API_ENDPOINTS,
  CONTROL_CHAR_REGEX,
  apiRequest,
  getApiBaseUrl,
  getAuthToken,
  isDangerousMediaScheme,
  resolveMediaUrl,
} from './runtime';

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


export async function getHealth(): Promise<IHealthResponse> {
  'background only';
  return apiRequest<IHealthResponse>(API_ENDPOINTS.HEALTH);
}

export async function getAbout(): Promise<IAboutResponse> {
  'background only';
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
  const effectiveToken = token !== undefined ? token : getAuthToken();
  return readCachedPostList(getApiBaseUrl(), pageNumber, pageSize, effectiveToken);
}

export function hydratePostListCache(
  pageNumber = 1,
  pageSize = 6,
  token?: string | null,
): Promise<CachedLookupResult<IPostList> | null> {
  const effectiveToken = token !== undefined ? token : getAuthToken();
  return hydratePostListFromStorage(getApiBaseUrl(), pageNumber, pageSize, effectiveToken);
}

export function getCachedRecentPosts(
  limit = 3,
  token?: string | null,
): { posts: IPostItem[]; isFresh: boolean } | null {
  const effectiveToken = token !== undefined ? token : getAuthToken();
  return readCachedRecentPosts(getApiBaseUrl(), limit, effectiveToken);
}

export function getCachedPostDetail(
  slugOrTitle: string,
  token?: string | null,
): CachedLookupResult<IPostItem> | null {
  const effectiveToken = token !== undefined ? token : getAuthToken();
  return readCachedPostDetail(getApiBaseUrl(), slugOrTitle, effectiveToken);
}

export function hydratePostDetailCache(
  slugOrTitle: string,
  token?: string | null,
): Promise<CachedLookupResult<IPostItem> | null> {
  const effectiveToken = token !== undefined ? token : getAuthToken();
  return hydratePostDetailFromStorage(getApiBaseUrl(), slugOrTitle, effectiveToken);
}

export interface PostMutationCacheOptions {
  previousRefs?: readonly (string | null | undefined)[];
}

export function invalidatePostCache(idOrSlug?: PostCacheRefInput): void {
  invalidatePostListCache();
  if (idOrSlug !== undefined) {
    invalidatePostDetailCache(idOrSlug);
  }
}

export function primePostDetailCache(
  post: IPostItem,
  token?: string | null,
): void {
  const canonicalRef = (post.slug || post.id || post._id || '').trim();
  if (!canonicalRef) {
    return;
  }
  const effectiveToken = token !== undefined ? token : getAuthToken();
  writeCachedPostDetail(getApiBaseUrl(), canonicalRef, effectiveToken, post);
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
  'background only';
  const baseUrl = getApiBaseUrl();
  const effectiveToken = token !== undefined ? token : getAuthToken();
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
  'background only';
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
  'background only';
  const baseUrl = getApiBaseUrl();
  const effectiveToken = token !== undefined ? token : getAuthToken();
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
  'background only';
  const cleanRef = (slugOrTitle || '').trim();
  if (!cleanRef) {
    return;
  }
  const effectiveToken = token !== undefined ? token : getAuthToken();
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
  'background only';
  const raw = await apiRequest<RawCreatePostResponse>(API_ENDPOINTS.POSTS, {
    method: 'POST',
    body: payload,
    token,
  });
  const post = normalizePost(raw?.post ?? {});
  invalidatePostListCache();
  if (post.slug || post.id) {
    const effectiveToken = token !== undefined ? token : getAuthToken();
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
  options?: PostMutationCacheOptions,
): Promise<IUpdatePostResponse> {
  'background only';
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
  invalidatePostDetailCache([
    idOrSlug,
    ...(options?.previousRefs ?? []),
    post.id,
    post._id,
    post.slug,
  ]);
  if (post.slug || post.id) {
    const effectiveToken = token !== undefined ? token : getAuthToken();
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
  options?: PostMutationCacheOptions,
): Promise<IDeletePostResponse> {
  'background only';
  const raw = await apiRequest<RawDeletePostResponse>(
    `${API_ENDPOINTS.POSTS}/${encodeURIComponent(idOrSlug)}`,
    {
      method: 'DELETE',
      token,
    },
  );
  invalidatePostListCache();
  invalidatePostDetailCache([
    idOrSlug,
    ...(options?.previousRefs ?? []),
    raw?.slug,
    raw?.postId,
  ]);
  return {
    message: raw?.message ?? 'Post deleted successfully',
    ...(typeof raw?.deleted === 'boolean' ? { deleted: raw.deleted } : {}),
    ...(typeof raw?.postId === 'string' ? { postId: raw.postId } : {}),
    ...(typeof raw?.slug === 'string' ? { slug: raw.slug } : {}),
  };
}

export async function getCategories(query: string): Promise<string[]> {
  'background only';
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

