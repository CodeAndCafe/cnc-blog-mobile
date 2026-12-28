export type MediaViewerLocaleCode = 'vi' | 'en' | 'ja';

export interface MediaViewerItem {
  id: string;
  kind: 'image' | 'video';
  inlineUrl: string;
  downloadUrl: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  token?: string;
}

export interface MediaViewerState {
  items: MediaViewerItem[];
  initialIndex: number;
  locale: MediaViewerLocaleCode;
}

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/g;

function isAllowedMediaUrl(raw: string): boolean {
  const trimmed = raw.replace(CONTROL_CHAR_REGEX, '').trim();
  if (!trimmed) {
    return false;
  }
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\') || trimmed.startsWith('\\')) {
    return false;
  }
  if (trimmed.startsWith('/')) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeMediaViewerLocale(
  raw: unknown,
  fallback: MediaViewerLocaleCode = 'vi',
): MediaViewerLocaleCode {
  if (raw === 'vi' || raw === 'en' || raw === 'ja') {
    return raw;
  }
  return fallback;
}

export function parseMediaViewerRequest(
  data: Record<string, unknown> | undefined,
  fallbackLocale: MediaViewerLocaleCode = 'vi',
): MediaViewerState | null {
  if (!data || typeof data !== 'object' || !Array.isArray(data.items)) {
    return null;
  }

  const rawInitialIndex =
    typeof data.initialIndex === 'number' && Number.isFinite(data.initialIndex)
      ? Math.floor(data.initialIndex)
      : 0;
  const clampedRawIndex =
    data.items.length > 0 ? Math.max(0, Math.min(rawInitialIndex, data.items.length - 1)) : 0;

  const items: MediaViewerItem[] = [];
  let mappedInitialIndex: number | null = null;

  for (let i = 0; i < data.items.length; i += 1) {
    const raw = data.items[i];
    if (!raw || typeof raw !== 'object') {
      continue;
    }
    const rec = raw as Record<string, unknown>;
    const kind = rec.kind === 'video' ? 'video' : rec.kind === 'image' ? 'image' : null;
    if (!kind) {
      continue;
    }

    const inlineUrl =
      typeof rec.inlineUrl === 'string'
        ? rec.inlineUrl.replace(CONTROL_CHAR_REGEX, '').trim()
        : '';
    const downloadUrl =
      typeof rec.downloadUrl === 'string'
        ? rec.downloadUrl.replace(CONTROL_CHAR_REGEX, '').trim()
        : '';
    if (!isAllowedMediaUrl(inlineUrl) || !isAllowedMediaUrl(downloadUrl)) {
      continue;
    }

    if (i === clampedRawIndex) {
      mappedInitialIndex = items.length;
    }

    const id =
      typeof rec.id === 'string' && rec.id.trim().length > 0 ? rec.id.trim() : `media-${i}`;
    const fileName =
      typeof rec.fileName === 'string' && rec.fileName.trim().length > 0
        ? rec.fileName.trim()
        : kind === 'video'
          ? 'video.mp4'
          : 'photo.jpg';
    const mimeType =
      typeof rec.mimeType === 'string' && rec.mimeType.trim().length > 0
        ? rec.mimeType.trim()
        : kind === 'video'
          ? 'video/mp4'
          : 'image/jpeg';
    const sizeBytes =
      typeof rec.sizeBytes === 'number' && Number.isFinite(rec.sizeBytes) && rec.sizeBytes >= 0
        ? Math.floor(rec.sizeBytes)
        : 0;
    const token =
      typeof rec.token === 'string' && rec.token.trim().length > 0 ? rec.token.trim() : undefined;

    items.push({
      id,
      kind,
      inlineUrl,
      downloadUrl,
      fileName,
      mimeType,
      sizeBytes,
      ...(token ? { token } : {}),
    });
  }

  if (items.length === 0) {
    return null;
  }

  const fallbackIndex = mappedInitialIndex ?? rawInitialIndex;
  const clampedIndex = Math.max(0, Math.min(fallbackIndex, items.length - 1));
  return {
    items,
    initialIndex: clampedIndex,
    locale: normalizeMediaViewerLocale(data.locale, fallbackLocale),
  };
}

export function resolveAuthenticatedInlineUrl(item: MediaViewerItem): string {
  const raw = item.inlineUrl.trim();
  if (!raw || !item.token) {
    return raw;
  }
  try {
    const isAbsolute = /^https?:\/\//i.test(raw);
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://api.codeandcafe.com';
    const parsed = new URL(raw, isAbsolute ? undefined : origin);
    if (!parsed.searchParams.has('inline')) {
      parsed.searchParams.set('inline', '1');
    }
    if (!parsed.searchParams.has('token')) {
      parsed.searchParams.set('token', item.token);
    }
    return isAbsolute ? parsed.toString() : `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return raw;
  }
}
