import {
  cancelUploadInBrowser,
  discardStagedMediaInBrowser,
  downloadFileInBrowser,
  pickAndUploadFileInBrowser as pickAndUploadBrowserImpl,
  stageMediaPickInBrowser,
  uploadStagedMediaInBrowser as uploadStagedBrowserImpl,
} from './fileBridgeBrowser';

export {
  cancelUploadInBrowser,
  discardStagedMediaInBrowser,
  downloadFileInBrowser,
  stageMediaPickInBrowser,
};

export interface FilePickAndUploadRequest {
  requestId: string;
  uploadUrl: string;
  token?: string;
  fieldName: string;
  accept: string;
  maxSizeBytes: number;
  extraFields?: Record<string, string>;
}

export interface FilePickAndUploadResult {
  requestId: string;
  cancelled: boolean;
  ok: boolean;
  status?: number;
  error?: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  body?: unknown;
}

export interface StagedMediaItem {
  stageId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'image' | 'video' | 'file';
  previewUrl?: string;
  width?: number;
  height?: number;
  durationMs?: number;
}

export interface StageMediaPickRequest {
  requestId: string;
  accept: string;
  maxFiles: number;
  maxSizeBytes: number;
}

export interface StageMediaPickResult {
  requestId: string;
  cancelled: boolean;
  ok: boolean;
  error?: string;
  items?: StagedMediaItem[];
}

export interface UploadStagedMediaRequest {
  requestId: string;
  stageIds: string[];
  uploadUrl: string;
  token?: string;
  fieldName: string;
  maxSizeBytes: number;
  extraFields?: Record<string, string>;
}

export interface UploadProgressPayload {
  requestId: string;
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  stageId?: string;
  fileIndex?: number;
  fileCount?: number;
}

export interface FileDownloadRequest {
  url: string;
  filename: string;
  mimeType?: string;
  token?: string;
}

export interface FileDownloadResult {
  ok: boolean;
  error?: string;
}

export interface AndroidFileBridgeLike {
  pickAndUploadFile?: (requestJson: string) => boolean;
  stageMediaPick?: (requestJson: string) => boolean;
  uploadStagedMedia?: (requestJson: string) => boolean;
  cancelUpload?: (requestJson: string) => boolean;
  discardStagedMedia?: (requestJson: string) => boolean;
  downloadFile?: (requestJson: string) => boolean;
}

const DEFAULT_MAX_UPLOAD_BYTES = 52_428_800;
export const MAX_MULTI_UPLOAD_FILES = 5;
export const MAX_TOTAL_UPLOAD_BYTES = 104_857_600;
const NATIVE_UPLOAD_TIMEOUT_MS = 300_000;

export function isPhotoAndVideoAccept(accept: string): boolean {
  const tokens = accept
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0);
  if (tokens.length === 0) return false;
  let hasImage = false;
  let hasVideo = false;
  for (const token of tokens) {
    if (token === '*' || token === '*/*') return false;
    if (token.startsWith('image/')) hasImage = true;
    else if (token.startsWith('video/')) hasVideo = true;
    else return false;
  }
  return hasImage && hasVideo;
}

export function shouldAllowMultipleBrowserFiles(
  req: Pick<FilePickAndUploadRequest, 'accept' | 'uploadUrl'>,
): boolean {
  if (isPhotoAndVideoAccept(req.accept)) return true;
  return req.uploadUrl.includes('/attachments');
}

type UploadWaiter = (result: FilePickAndUploadResult) => void;
type StagedWaiter = (result: StageMediaPickResult) => void;
type ProgressListener = (payload: UploadProgressPayload) => void;

const pendingUploadWaiters = new Map<string, UploadWaiter>();
const pendingStagedWaiters = new Map<string, StagedWaiter>();
let uploadProgressListener: ProgressListener | null = null;
let fallbackRequestSeq = 0;

export function setUploadProgressListener(listener: ProgressListener | null): void {
  uploadProgressListener = listener;
}

function emitUploadProgress(payload: UploadProgressPayload): void {
  if (!uploadProgressListener) return;
  try {
    uploadProgressListener(payload);
  } catch {
    // Isolate progress callback errors.
  }
}

export function pickAndUploadFileInBrowser(
  req: FilePickAndUploadRequest,
): Promise<FilePickAndUploadResult> {
  return pickAndUploadBrowserImpl(req, emitUploadProgress);
}

export function uploadStagedMediaInBrowser(
  req: UploadStagedMediaRequest,
): Promise<FilePickAndUploadResult> {
  return uploadStagedBrowserImpl(req, emitUploadProgress);
}

function isAllowedBrowserUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\') || trimmed.startsWith('\\')) {
    return false;
  }
  if (trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function sanitizeDownloadFilename(raw: string): string {
  const cleaned = raw.replace(/[\r\n\0/\\:*?"<>|]+/g, '_').trim();
  return cleaned.length > 0 ? cleaned.slice(0, 180) : 'download';
}

function extractExtraFields(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const cleaned: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof key === 'string' && key.trim().length > 0 && typeof value === 'string') {
      cleaned[key] = value;
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export function parseFilePickAndUploadRequest(
  data: Record<string, unknown> | undefined,
): FilePickAndUploadRequest | null {
  if (!data || typeof data !== 'object') return null;
  const uploadUrl = typeof data.uploadUrl === 'string' ? data.uploadUrl.trim() : '';
  if (!uploadUrl || !isAllowedBrowserUrl(uploadUrl)) return null;
  const requestId =
    typeof data.requestId === 'string' && data.requestId.trim().length > 0
      ? data.requestId.trim()
      : `fup-${Date.now()}-${++fallbackRequestSeq}`;
  const fieldName =
    typeof data.fieldName === 'string' && data.fieldName.trim().length > 0
      ? data.fieldName.trim()
      : 'file';
  const accept =
    typeof data.accept === 'string' && data.accept.trim().length > 0 ? data.accept.trim() : '*/*';
  const maxSizeBytes =
    typeof data.maxSizeBytes === 'number' &&
    Number.isFinite(data.maxSizeBytes) &&
    data.maxSizeBytes > 0
      ? Math.floor(data.maxSizeBytes)
      : DEFAULT_MAX_UPLOAD_BYTES;
  const token =
    typeof data.token === 'string' && data.token.trim().length > 0 ? data.token.trim() : undefined;
  const extraFields = extractExtraFields(data.extraFields);

  return {
    requestId,
    uploadUrl,
    ...(token ? { token } : {}),
    fieldName,
    accept,
    maxSizeBytes,
    ...(extraFields ? { extraFields } : {}),
  };
}

export function parseStageMediaPickRequest(
  data: Record<string, unknown> | undefined,
): StageMediaPickRequest {
  const requestId =
    typeof data?.requestId === 'string' && data.requestId.trim().length > 0
      ? data.requestId.trim()
      : `stg-${Date.now()}-${++fallbackRequestSeq}`;
  const accept =
    typeof data?.accept === 'string' && data.accept.trim().length > 0
      ? data.accept.trim()
      : 'image/*,video/*';
  const maxFiles =
    typeof data?.maxFiles === 'number' && Number.isFinite(data.maxFiles) && data.maxFiles > 0
      ? Math.min(MAX_MULTI_UPLOAD_FILES, Math.floor(data.maxFiles))
      : MAX_MULTI_UPLOAD_FILES;
  const maxSizeBytes =
    typeof data?.maxSizeBytes === 'number' &&
    Number.isFinite(data.maxSizeBytes) &&
    data.maxSizeBytes > 0
      ? Math.floor(data.maxSizeBytes)
      : DEFAULT_MAX_UPLOAD_BYTES;
  return { requestId, accept, maxFiles, maxSizeBytes };
}

export function parseUploadStagedMediaRequest(
  data: Record<string, unknown> | undefined,
): UploadStagedMediaRequest | null {
  if (!data || typeof data !== 'object') return null;
  const uploadUrl = typeof data.uploadUrl === 'string' ? data.uploadUrl.trim() : '';
  if (!uploadUrl || !isAllowedBrowserUrl(uploadUrl)) return null;
  const rawStageIds = Array.isArray(data.stageIds) ? data.stageIds : [];
  const stageIds = Array.from(
    new Set(
      rawStageIds
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        .map((id) => id.trim()),
    ),
  ).slice(0, MAX_MULTI_UPLOAD_FILES);
  if (stageIds.length === 0) return null;

  const requestId =
    typeof data.requestId === 'string' && data.requestId.trim().length > 0
      ? data.requestId.trim()
      : `fup-${Date.now()}-${++fallbackRequestSeq}`;
  const fieldName =
    typeof data.fieldName === 'string' && data.fieldName.trim().length > 0
      ? data.fieldName.trim()
      : 'file';
  const maxSizeBytes =
    typeof data.maxSizeBytes === 'number' &&
    Number.isFinite(data.maxSizeBytes) &&
    data.maxSizeBytes > 0
      ? Math.floor(data.maxSizeBytes)
      : DEFAULT_MAX_UPLOAD_BYTES;
  const token =
    typeof data.token === 'string' && data.token.trim().length > 0 ? data.token.trim() : undefined;
  const extraFields = extractExtraFields(data.extraFields);

  return {
    requestId,
    stageIds,
    uploadUrl,
    ...(token ? { token } : {}),
    fieldName,
    maxSizeBytes,
    ...(extraFields ? { extraFields } : {}),
  };
}

export function parseFileDownloadRequest(
  data: Record<string, unknown> | undefined,
): FileDownloadRequest | null {
  if (!data || typeof data !== 'object') return null;
  const url = typeof data.url === 'string' ? data.url.trim() : '';
  if (!url || !isAllowedBrowserUrl(url)) return null;
  const filename = sanitizeDownloadFilename(
    typeof data.filename === 'string' ? data.filename : 'download',
  );
  const mimeType =
    typeof data.mimeType === 'string' && data.mimeType.trim().length > 0
      ? data.mimeType.trim()
      : undefined;
  const token =
    typeof data.token === 'string' && data.token.trim().length > 0 ? data.token.trim() : undefined;
  return {
    url,
    filename,
    ...(mimeType ? { mimeType } : {}),
    ...(token ? { token } : {}),
  };
}

export function parseFilePickAndUploadResult(
  raw: unknown,
  fallbackRequestId = '',
): FilePickAndUploadResult {
  try {
    const obj =
      typeof raw === 'string' && raw.trim().length > 0
        ? (JSON.parse(raw) as Record<string, unknown>)
        : raw && typeof raw === 'object'
          ? (raw as Record<string, unknown>)
          : null;
    if (!obj) {
      return { requestId: fallbackRequestId, cancelled: false, ok: false, error: 'invalid_result' };
    }
    const requestId =
      typeof obj.requestId === 'string' && obj.requestId.trim().length > 0
        ? obj.requestId.trim()
        : fallbackRequestId;
    const cancelled = Boolean(obj.cancelled);
    const ok = !cancelled && Boolean(obj.ok);
    const status =
      typeof obj.status === 'number' && Number.isFinite(obj.status) ? obj.status : undefined;
    const error =
      typeof obj.error === 'string' && obj.error.trim().length > 0 ? obj.error.trim() : undefined;
    const fileName =
      typeof obj.fileName === 'string' && obj.fileName.trim().length > 0
        ? obj.fileName.trim()
        : undefined;
    const mimeType =
      typeof obj.mimeType === 'string' && obj.mimeType.trim().length > 0
        ? obj.mimeType.trim()
        : undefined;
    const sizeBytes =
      typeof obj.sizeBytes === 'number' && Number.isFinite(obj.sizeBytes) && obj.sizeBytes >= 0
        ? obj.sizeBytes
        : undefined;

    return {
      requestId,
      cancelled,
      ok,
      ...(status !== undefined ? { status } : {}),
      ...(error ? { error } : {}),
      ...(fileName ? { fileName } : {}),
      ...(mimeType ? { mimeType } : {}),
      ...(sizeBytes !== undefined ? { sizeBytes } : {}),
      ...(obj.body !== undefined ? { body: obj.body } : {}),
    };
  } catch {
    return { requestId: fallbackRequestId, cancelled: false, ok: false, error: 'invalid_result' };
  }
}

export function parseStageMediaPickResult(
  raw: unknown,
  fallbackRequestId = '',
): StageMediaPickResult {
  try {
    const obj =
      typeof raw === 'string' && raw.trim().length > 0
        ? (JSON.parse(raw) as Record<string, unknown>)
        : raw && typeof raw === 'object'
          ? (raw as Record<string, unknown>)
          : null;
    if (!obj) {
      return { requestId: fallbackRequestId, cancelled: false, ok: false, error: 'invalid_result' };
    }
    const requestId =
      typeof obj.requestId === 'string' && obj.requestId.trim().length > 0
        ? obj.requestId.trim()
        : fallbackRequestId;
    const cancelled = Boolean(obj.cancelled);
    const ok = !cancelled && Boolean(obj.ok);
    const error =
      typeof obj.error === 'string' && obj.error.trim().length > 0 ? obj.error.trim() : undefined;
    const rawItems = Array.isArray(obj.items) ? obj.items : [];
    const items: StagedMediaItem[] = [];
    for (const entry of rawItems) {
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Record<string, unknown>;
      const stageId = typeof rec.stageId === 'string' ? rec.stageId.trim() : '';
      if (!stageId) continue;
      const kind =
        rec.kind === 'image' || rec.kind === 'video' || rec.kind === 'file' ? rec.kind : 'file';
      items.push({
        stageId,
        fileName: typeof rec.fileName === 'string' && rec.fileName ? rec.fileName : 'file',
        mimeType:
          typeof rec.mimeType === 'string' && rec.mimeType
            ? rec.mimeType
            : 'application/octet-stream',
        sizeBytes:
          typeof rec.sizeBytes === 'number' && Number.isFinite(rec.sizeBytes) && rec.sizeBytes >= 0
            ? Math.floor(rec.sizeBytes)
            : 0,
        kind,
        ...(typeof rec.previewUrl === 'string' && rec.previewUrl.length > 0
          ? { previewUrl: rec.previewUrl }
          : {}),
        ...(typeof rec.width === 'number' && rec.width > 0 ? { width: Math.round(rec.width) } : {}),
        ...(typeof rec.height === 'number' && rec.height > 0
          ? { height: Math.round(rec.height) }
          : {}),
        ...(typeof rec.durationMs === 'number' && rec.durationMs > 0
          ? { durationMs: Math.round(rec.durationMs) }
          : {}),
      });
    }
    return {
      requestId,
      cancelled,
      ok,
      ...(error ? { error } : {}),
      ...(items.length > 0 ? { items } : {}),
    };
  } catch {
    return { requestId: fallbackRequestId, cancelled: false, ok: false, error: 'invalid_result' };
  }
}

export function deliverFileUploadResult(payloadJson: string | Record<string, unknown>): void {
  const parsed = parseFilePickAndUploadResult(payloadJson);
  if (!parsed.requestId) return;
  const waiter = pendingUploadWaiters.get(parsed.requestId);
  if (!waiter) return;
  pendingUploadWaiters.delete(parsed.requestId);
  try {
    waiter(parsed);
  } catch {
    // Isolate callback errors.
  }
}

export function deliverStagedMediaResult(payloadJson: string | Record<string, unknown>): void {
  const parsed = parseStageMediaPickResult(payloadJson);
  if (!parsed.requestId) return;
  const waiter = pendingStagedWaiters.get(parsed.requestId);
  if (!waiter) return;
  pendingStagedWaiters.delete(parsed.requestId);
  try {
    waiter(parsed);
  } catch {
    // Isolate callback errors.
  }
}

export function deliverUploadProgress(payloadJson: string | Record<string, unknown>): void {
  try {
    const obj =
      typeof payloadJson === 'string' && payloadJson.trim().length > 0
        ? (JSON.parse(payloadJson) as Record<string, unknown>)
        : payloadJson && typeof payloadJson === 'object'
          ? (payloadJson as Record<string, unknown>)
          : null;
    if (!obj || typeof obj.requestId !== 'string' || !obj.requestId.trim()) return;
    const loadedBytes =
      typeof obj.loadedBytes === 'number' && Number.isFinite(obj.loadedBytes)
        ? Math.max(0, Math.round(obj.loadedBytes))
        : 0;
    const totalBytes =
      typeof obj.totalBytes === 'number' && Number.isFinite(obj.totalBytes)
        ? Math.max(0, Math.round(obj.totalBytes))
        : 0;
    const percent =
      typeof obj.percent === 'number' && Number.isFinite(obj.percent)
        ? Math.max(0, Math.min(100, Math.round(obj.percent)))
        : totalBytes > 0
          ? Math.max(0, Math.min(100, Math.round((loadedBytes / totalBytes) * 100)))
          : 0;
    emitUploadProgress({
      requestId: obj.requestId.trim(),
      loadedBytes,
      totalBytes,
      percent,
      ...(typeof obj.stageId === 'string' && obj.stageId.trim()
        ? { stageId: obj.stageId.trim() }
        : {}),
      ...(typeof obj.fileIndex === 'number' && obj.fileIndex >= 0
        ? { fileIndex: Math.floor(obj.fileIndex) }
        : {}),
      ...(typeof obj.fileCount === 'number' && obj.fileCount > 0
        ? { fileCount: Math.floor(obj.fileCount) }
        : {}),
    });
  } catch {
    // Ignore malformed upload progress payloads.
  }
}

function awaitNativeUploadResult(
  requestId: string,
  launch: () => boolean,
): Promise<FilePickAndUploadResult> {
  return new Promise<FilePickAndUploadResult>((resolve) => {
    let settled = false;
    const finish = (result: FilePickAndUploadResult) => {
      if (settled) return;
      settled = true;
      pendingUploadWaiters.delete(requestId);
      window.clearTimeout(timer);
      resolve(result);
    };
    const timer = window.setTimeout(() => {
      finish({ requestId, cancelled: false, ok: false, error: 'timeout' });
    }, NATIVE_UPLOAD_TIMEOUT_MS);
    pendingUploadWaiters.set(requestId, finish);
    try {
      if (!Boolean(launch())) {
        finish({ requestId, cancelled: false, ok: false, error: 'picker_launch_failed' });
      }
    } catch {
      finish({ requestId, cancelled: false, ok: false, error: 'picker_launch_failed' });
    }
  });
}

export function requestNativeFilePickAndUpload(
  bridge: AndroidFileBridgeLike,
  req: FilePickAndUploadRequest,
): Promise<FilePickAndUploadResult> {
  if (typeof bridge.pickAndUploadFile !== 'function') {
    return Promise.resolve({
      requestId: req.requestId,
      cancelled: false,
      ok: false,
      error: 'bridge_unavailable',
    });
  }
  return awaitNativeUploadResult(req.requestId, () =>
    Boolean(bridge.pickAndUploadFile?.(JSON.stringify(req))),
  );
}

export function requestNativeStageMediaPick(
  bridge: AndroidFileBridgeLike,
  req: StageMediaPickRequest,
): Promise<StageMediaPickResult> {
  if (typeof bridge.stageMediaPick !== 'function') {
    return Promise.resolve({
      requestId: req.requestId,
      cancelled: false,
      ok: false,
      error: 'bridge_unavailable',
    });
  }
  return new Promise<StageMediaPickResult>((resolve) => {
    let settled = false;
    const finish = (result: StageMediaPickResult) => {
      if (settled) return;
      settled = true;
      pendingStagedWaiters.delete(req.requestId);
      window.clearTimeout(timer);
      resolve(result);
    };
    const timer = window.setTimeout(() => {
      finish({ requestId: req.requestId, cancelled: false, ok: false, error: 'timeout' });
    }, NATIVE_UPLOAD_TIMEOUT_MS);
    pendingStagedWaiters.set(req.requestId, finish);
    try {
      if (!Boolean(bridge.stageMediaPick?.(JSON.stringify(req)))) {
        finish({ requestId: req.requestId, cancelled: false, ok: false, error: 'picker_launch_failed' });
      }
    } catch {
      finish({ requestId: req.requestId, cancelled: false, ok: false, error: 'picker_launch_failed' });
    }
  });
}

export function requestNativeUploadStagedMedia(
  bridge: AndroidFileBridgeLike,
  req: UploadStagedMediaRequest,
): Promise<FilePickAndUploadResult> {
  if (typeof bridge.uploadStagedMedia !== 'function') {
    return Promise.resolve({
      requestId: req.requestId,
      cancelled: false,
      ok: false,
      error: 'bridge_unavailable',
    });
  }
  return awaitNativeUploadResult(req.requestId, () =>
    Boolean(bridge.uploadStagedMedia?.(JSON.stringify(req))),
  );
}

export function requestNativeCancelUpload(
  bridge: AndroidFileBridgeLike,
  requestId: string,
): { ok: boolean; cancelled: boolean } {
  const cleanId = requestId.trim();
  if (!cleanId) return { ok: false, cancelled: false };
  let nativeCancelled = false;
  if (typeof bridge.cancelUpload === 'function') {
    try {
      nativeCancelled = Boolean(bridge.cancelUpload(JSON.stringify({ requestId: cleanId })));
    } catch {
      nativeCancelled = false;
    }
  }
  const waiter = pendingUploadWaiters.get(cleanId);
  if (waiter) {
    pendingUploadWaiters.delete(cleanId);
    try {
      waiter({ requestId: cleanId, cancelled: true, ok: false });
    } catch {
      // Isolate callback errors.
    }
    return { ok: true, cancelled: true };
  }
  return { ok: nativeCancelled, cancelled: nativeCancelled };
}

export function requestNativeDiscardStagedMedia(
  bridge: AndroidFileBridgeLike,
  stageIds: string[],
): { ok: boolean } {
  if (!stageIds.length || typeof bridge.discardStagedMedia !== 'function') {
    return { ok: false };
  }
  try {
    return { ok: Boolean(bridge.discardStagedMedia(JSON.stringify({ stageIds }))) };
  } catch {
    return { ok: false };
  }
}
