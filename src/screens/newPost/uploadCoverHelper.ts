import {
  API_ENDPOINTS,
  ApiError,
  getEffectiveApiBaseUrl,
  pickAndUploadFile,
  resolveMediaUrl,
} from '../../api/client';
import type { TranslateFn } from '../../utils/time';

export type CoverUploadResult =
  | { status: 'cancelled' }
  | { status: 'ok'; resolvedUrl: string }
  | { status: 'error'; errorMessage: string };

export async function uploadPostCoverImage(
  token: string | null | undefined,
  t: TranslateFn,
): Promise<CoverUploadResult> {
  'background only';
  try {
    const apiBase = getEffectiveApiBaseUrl();
    const uploadUrl = `${apiBase}${API_ENDPOINTS.UPLOAD_IMAGE}`;
    const result = await pickAndUploadFile({
      uploadUrl,
      token: token ?? undefined,
      fieldName: 'file',
      accept: 'image/*',
      maxSizeBytes: 20_971_520,
    });

    if (result.cancelled) {
      return { status: 'cancelled' };
    }

    if (!result.ok) {
      const bodyObj =
        result.body && typeof result.body === 'object'
          ? (result.body as Record<string, unknown>)
          : null;
      const serverErr =
        (typeof bodyObj?.message === 'string' && bodyObj.message.trim()) ||
        (typeof bodyObj?.error === 'string' && bodyObj.error.trim()) ||
        '';
      const errorMessage =
        result.error === 'file_too_large'
          ? t('pages.newPost.coverTooLarge')
          : serverErr || result.error || t('pages.newPost.coverLoadError');
      return { status: 'error', errorMessage };
    }

    const bodyObj =
      result.body && typeof result.body === 'object'
        ? (result.body as Record<string, unknown>)
        : null;
    const rawFilePath =
      (typeof bodyObj?.filePath === 'string' && bodyObj.filePath.trim()) ||
      (typeof bodyObj?.url === 'string' && bodyObj.url.trim()) ||
      '';
    const resolvedUrl = resolveMediaUrl(rawFilePath) || rawFilePath;
    if (!resolvedUrl) {
      return { status: 'error', errorMessage: t('pages.newPost.coverLoadError') };
    }

    return { status: 'ok', resolvedUrl };
  } catch (err: unknown) {
    const errorMessage =
      err instanceof ApiError
        ? err.message
        : err instanceof Error
          ? err.message
          : t('pages.newPost.coverLoadError');
    return { status: 'error', errorMessage };
  }
}
