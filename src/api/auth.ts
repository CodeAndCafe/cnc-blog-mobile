import type {
  ICreateAccountPayload,
  ILoginPayload,
  ILoginResponse,
  ILogoutResponse,
  IMyCvResponse,
  IPublicCvData,
  IPublicCvResponse,
  IPublicCvUser,
  IRegisterResponse,
  IResendVerificationPayload,
  IResendVerificationResponse,
  IUploadImageResponse,
  IUserProfile,
  IVerifyEmailResponse,
  LanguageCode,
  RawPostItem,
} from '../types/models';
import { normalizePost, normalizeProfile } from './posts';
import {
  API_ENDPOINTS,
  ApiError,
  DEFAULT_PRODUCTION_API_URL,
  DEFAULT_REQUEST_TIMEOUT_MS,
  apiRequest,
  getApiBaseUrl,
  getAuthToken,
  invokeOnUnauthorized,
  resolveFetch,
  resolveMediaUrl,
} from './runtime';

export async function registerUser(payload: ICreateAccountPayload): Promise<IRegisterResponse> {
  'background only';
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
  'background only';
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
  'background only';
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
  'background only';
  return apiRequest<ILoginResponse>(API_ENDPOINTS.LOGIN, {
    method: 'POST',
    body: payload,
  });
}

export async function requestPasswordReset(
  email: string,
  locale?: LanguageCode,
): Promise<{ message: string; sent: boolean }> {
  'background only';
  return apiRequest<{ message: string; sent: boolean }>(API_ENDPOINTS.FORGOT_PASSWORD, {
    method: 'POST',
    body: {
      email: email.trim(),
      locale: locale || 'vi',
    },
  });
}

export async function getProfile(token?: string): Promise<IUserProfile> {
  'background only';
  const raw = await apiRequest<Partial<IUserProfile>>(API_ENDPOINTS.PROFILE, {
    method: 'GET',
    token,
  });
  return normalizeProfile(raw);
}

export async function getMyCv(token?: string): Promise<IMyCvResponse> {
  'background only';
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
  'background only';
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
  'background only';
  const url = `${getApiBaseUrl()}${API_ENDPOINTS.UPLOAD_IMAGE}`;
  const effectiveToken = token !== undefined ? token : getAuthToken();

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
        invokeOnUnauthorized();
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
  'background only';
  return apiRequest<ILogoutResponse>(API_ENDPOINTS.AUTH_LOGOUT, {
    method: 'GET',
  });
}

export function getRauthySsoUrl(): string {
  const base = getApiBaseUrl() || DEFAULT_PRODUCTION_API_URL;
  return `${base}${API_ENDPOINTS.AUTH_RAUTHY}`;
}

