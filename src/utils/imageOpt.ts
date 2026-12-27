import { DEFAULT_PRODUCTION_API_URL, getApiBaseUrl } from '../api/client';

export const IMAGE_WIDTH_BUCKETS = [
  48, 64, 96, 128, 320, 480, 640, 800, 1200,
] as const;

export type ImageWidthBucket = (typeof IMAGE_WIDTH_BUCKETS)[number];

export const DEFAULT_IMAGE_QUALITY = 82;
export const MIN_IMAGE_QUALITY = 60;
export const MAX_IMAGE_QUALITY = 90;

const DEFAULT_API_MEDIA_HOST = 'api.codeandcafe.com';
const FIRST_PARTY_S3_HOST = 's3.codeandcafe.com';
const FIRST_PARTY_S3_PREFIX = '/cnc-blog/';
const API_IMAGES_PREFIX = '/images/';
const SKIP_OPTIMIZATION_EXT_RE = /\.(svg|gif|ico)$/i;

export interface OptimizeImageOptions {
  quality?: number;
  apiOrigin?: string;
}

export interface MobileImageSources {
  src: string;
  fallbackSrc: string;
  isOptimized: boolean;
}

export type MobileCoverVariant = 'featured' | 'compact' | 'detail';

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function hasPathTraversal(pathname: string): boolean {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return true;
  }
  const segments = decoded.split('/');
  return segments.some((seg) => seg === '..' || seg.includes('\\'));
}

function isSkippableExtension(pathname: string): boolean {
  return SKIP_OPTIMIZATION_EXT_RE.test(pathname);
}

function parseOrigin(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return '';
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin;
    }
  } catch {
    return '';
  }
  return '';
}

function resolveConfiguredApiOrigin(explicitOrigin?: string): string {
  if (explicitOrigin !== undefined) {
    return parseOrigin(explicitOrigin);
  }
  return parseOrigin(getApiBaseUrl());
}

/**
 * Snap a requested CSS/device pixel width to the nearest supported backend bucket
 * without exceeding the maximum bucket (1200).
 */
export function snapImageWidth(width: number): ImageWidthBucket {
  if (!Number.isFinite(width) || width <= 0) {
    return 480;
  }
  for (const bucket of IMAGE_WIDTH_BUCKETS) {
    if (width <= bucket) {
      return bucket;
    }
  }
  return IMAGE_WIDTH_BUCKETS[IMAGE_WIDTH_BUCKETS.length - 1];
}

/**
 * Clamp requested JPEG/WebP quality to the backend-allowed range [60, 90].
 */
export function clampImageQuality(quality?: number): number {
  if (quality === undefined || !Number.isFinite(quality)) {
    return DEFAULT_IMAGE_QUALITY;
  }
  return Math.min(
    MAX_IMAGE_QUALITY,
    Math.max(MIN_IMAGE_QUALITY, Math.round(quality)),
  );
}

type ClassifiedImageSource =
  | { kind: 'api-image'; parsed: URL; relative: boolean }
  | { kind: 's3-image'; rawUrl: string; proxyOrigin: string }
  | { kind: 'passthrough' };

function classifyImageSource(
  rawUrl: string,
  explicitApiOrigin?: string,
): ClassifiedImageSource {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || hasControlChars(trimmed)) {
    return { kind: 'passthrough' };
  }

  const configuredOrigin = resolveConfiguredApiOrigin(explicitApiOrigin);

  if (trimmed.startsWith(API_IMAGES_PREFIX)) {
    if (trimmed.startsWith('//') || trimmed.startsWith('/\\') || hasPathTraversal(trimmed)) {
      return { kind: 'passthrough' };
    }
    const base = configuredOrigin || DEFAULT_PRODUCTION_API_URL;
    try {
      const parsed = new URL(trimmed, base);
      if (
        !parsed.pathname.startsWith(API_IMAGES_PREFIX) ||
        parsed.pathname.length <= API_IMAGES_PREFIX.length ||
        hasPathTraversal(parsed.pathname) ||
        isSkippableExtension(parsed.pathname)
      ) {
        return { kind: 'passthrough' };
      }
      return {
        kind: 'api-image',
        parsed,
        relative: !configuredOrigin,
      };
    } catch {
      return { kind: 'passthrough' };
    }
  }

  if (!/^https?:\/\//i.test(trimmed) || hasPathTraversal(trimmed)) {
    return { kind: 'passthrough' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { kind: 'passthrough' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { kind: 'passthrough' };
  }

  if (hasPathTraversal(parsed.pathname) || isSkippableExtension(parsed.pathname)) {
    return { kind: 'passthrough' };
  }

  const hostname = parsed.hostname.toLowerCase();
  const matchesDefaultApi =
    parsed.protocol === 'https:' && hostname === DEFAULT_API_MEDIA_HOST;
  const matchesConfiguredApi =
    Boolean(configuredOrigin) &&
    parsed.origin.toLowerCase() === configuredOrigin.toLowerCase();

  if (
    (matchesDefaultApi || matchesConfiguredApi) &&
    parsed.pathname.startsWith(API_IMAGES_PREFIX) &&
    parsed.pathname.length > API_IMAGES_PREFIX.length
  ) {
    return { kind: 'api-image', parsed, relative: false };
  }

  if (
    parsed.protocol === 'https:' &&
    hostname === FIRST_PARTY_S3_HOST &&
    parsed.pathname.startsWith(FIRST_PARTY_S3_PREFIX) &&
    parsed.pathname.length > FIRST_PARTY_S3_PREFIX.length
  ) {
    return {
      kind: 's3-image',
      rawUrl: trimmed,
      proxyOrigin: configuredOrigin || DEFAULT_PRODUCTION_API_URL,
    };
  }

  return { kind: 'passthrough' };
}

/**
 * Build a backend-optimized image URL for a given width bucket and quality.
 * Non-eligible URLs (third-party hosts, data URIs, SVGs, GIFs) are returned unchanged.
 */
export function buildOptimizedImageUrl(
  rawUrl: string,
  width: number,
  options?: OptimizeImageOptions,
): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return '';
  }

  const classified = classifyImageSource(trimmed, options?.apiOrigin);
  if (classified.kind === 'passthrough') {
    return trimmed;
  }

  const bucket = snapImageWidth(width);
  const quality = clampImageQuality(options?.quality);

  if (classified.kind === 'api-image') {
    const nextUrl = new URL(classified.parsed.toString());
    nextUrl.searchParams.set('w', String(bucket));
    nextUrl.searchParams.set('q', String(quality));
    if (classified.relative) {
      return `${nextUrl.pathname}${nextUrl.search}`;
    }
    return nextUrl.toString();
  }

  return `${classified.proxyOrigin}/api/media/image?url=${encodeURIComponent(classified.rawUrl)}&w=${bucket}&q=${quality}`;
}

export function buildMobileImageSources(
  rawUrl: string,
  width: number,
  options?: OptimizeImageOptions,
): MobileImageSources {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { src: '', fallbackSrc: '', isOptimized: false };
  }
  const optimized = buildOptimizedImageUrl(trimmed, width, options);
  return {
    src: optimized,
    fallbackSrc: trimmed,
    isOptimized: optimized !== trimmed,
  };
}

export function getMobileCoverImageSources(
  rawUrl: string,
  variant: MobileCoverVariant,
  options?: OptimizeImageOptions,
): MobileImageSources {
  const width = variant === 'compact' ? 320 : 800;
  return buildMobileImageSources(rawUrl, width, options);
}

export function getMobileAvatarImageSources(
  rawUrl: string,
  sizePx = 32,
  options?: OptimizeImageOptions,
): MobileImageSources {
  const width = sizePx <= 32 ? 96 : 128;
  return buildMobileImageSources(rawUrl, width, options);
}

export function getMobileArticleImageSources(
  rawUrl: string,
  options?: OptimizeImageOptions,
): MobileImageSources {
  return buildMobileImageSources(rawUrl, 800, options);
}
