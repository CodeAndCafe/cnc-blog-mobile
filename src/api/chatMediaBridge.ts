import type { FilePickAndUploadResult } from '../types/models';
import {
  getAuthToken,
  getNativeModulesRuntime,
  isDangerousMediaScheme,
} from './runtime';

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
  requestId?: string;
  accept: string;
  maxFiles?: number;
  maxSizeBytes?: number;
}

export interface StageMediaPickResult {
  requestId: string;
  cancelled: boolean;
  ok: boolean;
  error?: string;
  items: StagedMediaItem[];
}

export interface UploadStagedMediaRequest {
  requestId?: string;
  stageIds: string[];
  uploadUrl: string;
  token?: string;
  fieldName?: string;
  maxSizeBytes?: number;
  extraFields?: Record<string, string>;
}

export interface UploadProgressEvent {
  requestId: string;
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  stageId?: string;
  fileIndex?: number;
  fileCount?: number;
}

let stagedRequestSeq = 0;
const STAGED_UPLOAD_TIMEOUT_MS = 300_000;

export function createFileUploadRequestId(prefix = 'fup'): string {
  'background only';
  return `${prefix}-${Date.now()}-${++stagedRequestSeq}`;
}

function unwrapBridgePayload(raw: unknown): Record<string, unknown> | null {
  let candidate = Array.isArray(raw) ? raw[0] : raw;
  if (typeof candidate === 'string' && candidate.trim().length > 0) {
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return null;
    }
  }
  return candidate && typeof candidate === 'object'
    ? (candidate as Record<string, unknown>)
    : null;
}

function normalizeStagedMediaItem(raw: unknown, idx: number): StagedMediaItem | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const stageId =
    typeof rec.stageId === 'string' && rec.stageId.trim().length > 0
      ? rec.stageId.trim()
      : `stage-${idx}`;
  const fileName =
    typeof rec.fileName === 'string' && rec.fileName.trim().length > 0
      ? rec.fileName.trim()
      : 'attachment';
  const mimeType =
    typeof rec.mimeType === 'string' && rec.mimeType.trim().length > 0
      ? rec.mimeType.trim()
      : 'application/octet-stream';
  const sizeBytes =
    typeof rec.sizeBytes === 'number' && Number.isFinite(rec.sizeBytes) && rec.sizeBytes >= 0
      ? Math.floor(rec.sizeBytes)
      : 0;
  const rawKind = typeof rec.kind === 'string' ? rec.kind.trim().toLowerCase() : '';
  const kind: 'image' | 'video' | 'file' =
    rawKind === 'image' || mimeType.toLowerCase().startsWith('image/')
      ? 'image'
      : rawKind === 'video' || mimeType.toLowerCase().startsWith('video/')
        ? 'video'
        : 'file';
  const previewUrl =
    typeof rec.previewUrl === 'string' &&
    rec.previewUrl.trim().length > 0 &&
    !isDangerousMediaScheme(rec.previewUrl)
      ? rec.previewUrl.trim()
      : undefined;
  const width =
    typeof rec.width === 'number' && Number.isFinite(rec.width) && rec.width > 0
      ? Math.round(rec.width)
      : undefined;
  const height =
    typeof rec.height === 'number' && Number.isFinite(rec.height) && rec.height > 0
      ? Math.round(rec.height)
      : undefined;
  const durationMs =
    typeof rec.durationMs === 'number' && Number.isFinite(rec.durationMs) && rec.durationMs >= 0
      ? Math.round(rec.durationMs)
      : undefined;

  return {
    stageId,
    fileName,
    mimeType,
    sizeBytes,
    kind,
    ...(previewUrl ? { previewUrl } : {}),
    ...(width ? { width } : {}),
    ...(height ? { height } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
  };
}

export function stageMediaPick(req: StageMediaPickRequest): Promise<StageMediaPickResult> {
  'background only';
  const requestId =
    typeof req.requestId === 'string' && req.requestId.trim().length > 0
      ? req.requestId.trim()
      : createFileUploadRequestId('stage');
  const payload: Record<string, unknown> = {
    requestId,
    accept: req.accept || '*/*',
    ...(typeof req.maxFiles === 'number' && req.maxFiles > 0
      ? { maxFiles: Math.floor(req.maxFiles) }
      : {}),
    ...(typeof req.maxSizeBytes === 'number' && req.maxSizeBytes > 0
      ? { maxSizeBytes: Math.floor(req.maxSizeBytes) }
      : {}),
  };

  const bridge = getNativeModulesRuntime()?.bridge;
  if (bridge && typeof bridge.call === 'function') {
    return new Promise<StageMediaPickResult>((resolve) => {
      let settled = false;
      const finish = (result: StageMediaPickResult) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(result);
      };
      const timer = setTimeout(() => {
        finish({ requestId, cancelled: false, ok: false, error: 'timeout', items: [] });
      }, STAGED_UPLOAD_TIMEOUT_MS);

      try {
        bridge.call?.('file.stageMediaPick', payload, (raw: unknown) => {
          const rec = unwrapBridgePayload(raw);
          if (!rec) {
            finish({ requestId, cancelled: false, ok: false, error: 'unsupported', items: [] });
            return;
          }
          const cancelled = Boolean(rec.cancelled);
          if (!cancelled && !Array.isArray(rec.items)) {
            finish({
              requestId,
              cancelled: false,
              ok: false,
              error:
                typeof rec.error === 'string' && rec.error.trim().length > 0
                  ? rec.error.trim()
                  : 'unsupported',
              items: [],
            });
            return;
          }
          const ok = !cancelled && Boolean(rec.ok);
          const items = Array.isArray(rec.items)
            ? rec.items
                .map((item, idx) => normalizeStagedMediaItem(item, idx))
                .filter((item): item is StagedMediaItem => item !== null)
            : [];
          finish({
            requestId:
              typeof rec.requestId === 'string' && rec.requestId.trim().length > 0
                ? rec.requestId.trim()
                : requestId,
            cancelled,
            ok,
            ...(typeof rec.error === 'string' && rec.error.trim().length > 0
              ? { error: rec.error.trim() }
              : {}),
            items,
          });
        });
      } catch {
        finish({ requestId, cancelled: false, ok: false, error: 'bridge_error', items: [] });
      }
    });
  }

  return Promise.resolve({
    requestId,
    cancelled: false,
    ok: false,
    error: 'bridge_unavailable',
    items: [],
  });
}

export function uploadStagedMedia(req: UploadStagedMediaRequest): Promise<FilePickAndUploadResult> {
  'background only';
  const requestId =
    typeof req.requestId === 'string' && req.requestId.trim().length > 0
      ? req.requestId.trim()
      : createFileUploadRequestId('sup');
  const effectiveToken = req.token !== undefined ? req.token : (getAuthToken() ?? undefined);
  const payload: Record<string, unknown> = {
    requestId,
    stageIds: req.stageIds,
    uploadUrl: req.uploadUrl,
    ...(effectiveToken ? { token: effectiveToken } : {}),
    fieldName: req.fieldName || 'file',
    ...(typeof req.maxSizeBytes === 'number' && req.maxSizeBytes > 0
      ? { maxSizeBytes: Math.floor(req.maxSizeBytes) }
      : {}),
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
        finish({ requestId, cancelled: false, ok: false, error: 'timeout' });
      }, STAGED_UPLOAD_TIMEOUT_MS);

      try {
        bridge.call?.('file.uploadStagedMedia', payload, (raw: unknown) => {
          const rec = unwrapBridgePayload(raw);
          if (!rec) {
            finish({ requestId, cancelled: false, ok: false, error: 'invalid_result' });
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
        });
      } catch {
        finish({ requestId, cancelled: false, ok: false, error: 'bridge_error' });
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

export function cancelFileUpload(requestId: string): Promise<{ ok: boolean; cancelled: boolean }> {
  'background only';
  const cleanId = requestId.trim();
  if (!cleanId) {
    return Promise.resolve({ ok: false, cancelled: false });
  }
  const bridge = getNativeModulesRuntime()?.bridge;
  if (bridge && typeof bridge.call === 'function') {
    return new Promise<{ ok: boolean; cancelled: boolean }>((resolve) => {
      let settled = false;
      const done = (val: { ok: boolean; cancelled: boolean }) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(val);
      };
      const timer = setTimeout(() => done({ ok: false, cancelled: false }), 2500);
      try {
        bridge.call?.('file.cancelUpload', { requestId: cleanId }, (raw: unknown) => {
          const rec = unwrapBridgePayload(raw);
          done({
            ok: Boolean(rec?.ok),
            cancelled: Boolean(rec?.cancelled ?? rec?.ok),
          });
        });
      } catch {
        done({ ok: false, cancelled: false });
      }
    });
  }
  return Promise.resolve({ ok: false, cancelled: false });
}

export function discardStagedMedia(stageIds: string[]): void {
  'background only';
  if (!Array.isArray(stageIds) || stageIds.length === 0) {
    return;
  }
  try {
    const bridge = getNativeModulesRuntime()?.bridge;
    if (bridge && typeof bridge.call === 'function') {
      bridge.call('file.discardStagedMedia', { stageIds }, () => {});
    }
  } catch {
    // Ignore bridge errors
  }
}

export function parseUploadProgressPayload(raw: unknown): UploadProgressEvent | null {
  'background only';
  const rec = unwrapBridgePayload(raw);
  if (!rec) {
    return null;
  }
  const requestId = typeof rec.requestId === 'string' ? rec.requestId.trim() : '';
  if (!requestId) {
    return null;
  }
  const loadedBytes =
    typeof rec.loadedBytes === 'number' && Number.isFinite(rec.loadedBytes) && rec.loadedBytes >= 0
      ? Math.round(rec.loadedBytes)
      : 0;
  const totalBytes =
    typeof rec.totalBytes === 'number' && Number.isFinite(rec.totalBytes) && rec.totalBytes >= 0
      ? Math.round(rec.totalBytes)
      : 0;
  const rawPercent =
    typeof rec.percent === 'number' && Number.isFinite(rec.percent)
      ? rec.percent
      : totalBytes > 0
        ? (loadedBytes / totalBytes) * 100
        : 0;
  const percent = Math.max(0, Math.min(100, Math.round(rawPercent)));
  return {
    requestId,
    loadedBytes,
    totalBytes,
    percent,
    ...(typeof rec.stageId === 'string' && rec.stageId.trim()
      ? { stageId: rec.stageId.trim() }
      : {}),
    ...(typeof rec.fileIndex === 'number' && Number.isFinite(rec.fileIndex)
      ? { fileIndex: Math.floor(rec.fileIndex) }
      : {}),
    ...(typeof rec.fileCount === 'number' && Number.isFinite(rec.fileCount)
      ? { fileCount: Math.floor(rec.fileCount) }
      : {}),
  };
}
