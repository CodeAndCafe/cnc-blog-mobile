import type {
  FileDownloadRequest,
  FileDownloadResult,
  FilePickAndUploadRequest,
  FilePickAndUploadResult,
  StageMediaPickRequest,
  StageMediaPickResult,
  StagedMediaItem,
  UploadProgressPayload,
  UploadStagedMediaRequest,
} from './fileBridgeHelper';
import {
  MAX_MULTI_UPLOAD_FILES,
  MAX_TOTAL_UPLOAD_BYTES,
  isPhotoAndVideoAccept,
  shouldAllowMultipleBrowserFiles,
} from './fileBridgeHelper';

interface BrowserStagedEntry {
  file: File;
  previewUrl?: string;
  item: StagedMediaItem;
}

interface ActiveBrowserUpload {
  abort: () => void;
}

const stagedBrowserEntries = new Map<string, BrowserStagedEntry>();
const activeBrowserUploads = new Map<string, ActiveBrowserUpload>();
let browserStageSeq = 0;

function classifyBrowserMediaKind(mimeType: string, fileName: string): 'image' | 'video' | 'file' {
  const lower = mimeType.trim().toLowerCase();
  if (lower.startsWith('image/')) return 'image';
  if (lower.startsWith('video/')) return 'video';
  const ext = fileName.toLowerCase();
  if (/\.(png|jpe?g|webp|gif|avif|bmp|heic|heif)$/.test(ext)) return 'image';
  if (/\.(mp4|webm|mov|m4v|3gp|mkv|ogv)$/.test(ext)) return 'video';
  return 'file';
}

function pickFilesViaBrowser(accept: string, maxFiles: number): Promise<File[]> {
  const allowMultiple = maxFiles > 1;
  return new Promise<File[]>((resolve) => {
    if (typeof document === 'undefined' || !document.body) {
      resolve([]);
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept || '*/*';
    input.multiple = allowMultiple;
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.opacity = '0';
    input.style.pointerEvents = 'none';

    let settled = false;
    let focusTimer: number | null = null;

    const cleanup = () => {
      if (focusTimer !== null) {
        window.clearTimeout(focusTimer);
        focusTimer = null;
      }
      input.removeEventListener('change', handleChange);
      input.removeEventListener('cancel', handleCancel);
      window.removeEventListener('focus', handleWindowFocus);
      if (input.parentNode) input.parentNode.removeChild(input);
    };

    const finish = (files: File[]) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(files);
    };

    const handleChange = () => {
      const list = input.files ? Array.from(input.files) : [];
      finish(list.slice(0, Math.max(1, maxFiles)));
    };
    const handleCancel = () => finish([]);
    const handleWindowFocus = () => {
      if (focusTimer !== null) window.clearTimeout(focusTimer);
      focusTimer = window.setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) finish([]);
      }, 400);
    };

    input.addEventListener('change', handleChange);
    input.addEventListener('cancel', handleCancel);
    window.addEventListener('focus', handleWindowFocus);

    document.body.appendChild(input);
    try {
      input.click();
    } catch {
      finish([]);
    }
  });
}

function probeImageDimensions(url: string): Promise<{ width?: number; height?: number }> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve({});
      return;
    }
    const img = new Image();
    img.onload = () => {
      resolve({
        ...(img.naturalWidth > 0 ? { width: img.naturalWidth } : {}),
        ...(img.naturalHeight > 0 ? { height: img.naturalHeight } : {}),
      });
    };
    img.onerror = () => resolve({});
    img.src = url;
  });
}

function validateBrowserFiles(
  files: File[],
  requestId: string,
  maxSizeBytes: number,
): FilePickAndUploadResult | null {
  let totalSizeBytes = 0;
  for (const file of files) {
    const fName = file.name || 'file';
    const fMime = file.type || 'application/octet-stream';
    const fSize = file.size;
    if (fSize <= 0) {
      return {
        requestId,
        cancelled: false,
        ok: false,
        error: 'empty_file',
        fileName: fName,
        mimeType: fMime,
        sizeBytes: fSize,
      };
    }
    if (maxSizeBytes > 0 && fSize > maxSizeBytes) {
      return {
        requestId,
        cancelled: false,
        ok: false,
        error: 'file_too_large',
        fileName: fName,
        mimeType: fMime,
        sizeBytes: fSize,
      };
    }
    totalSizeBytes += fSize;
    if (totalSizeBytes > MAX_TOTAL_UPLOAD_BYTES) {
      return {
        requestId,
        cancelled: false,
        ok: false,
        error: 'total_too_large',
        fileName: fName,
        mimeType: fMime,
        sizeBytes: totalSizeBytes,
      };
    }
  }
  return null;
}

function uploadBrowserFilesWithXhr(params: {
  requestId: string;
  uploadUrl: string;
  token?: string;
  fieldName: string;
  extraFields?: Record<string, string>;
  files: File[];
  stageIds?: string[];
  onProgress: (payload: UploadProgressPayload) => void;
}): Promise<FilePickAndUploadResult> {
  const { requestId, uploadUrl, token, fieldName, extraFields, files, stageIds, onProgress } =
    params;
  const firstFile = files[0];
  const primaryFileName = firstFile?.name || 'file';
  const primaryMimeType = firstFile?.type || 'application/octet-stream';
  const totalSizeBytes = files.reduce((sum, f) => sum + f.size, 0);

  const formData = new FormData();
  if (extraFields) {
    for (const [key, value] of Object.entries(extraFields)) {
      formData.append(key, value);
    }
  }
  const safeField = fieldName || 'file';
  for (const file of files) {
    formData.append(safeField, file, file.name || 'file');
  }

  return new Promise<FilePickAndUploadResult>((resolve) => {
    let settled = false;
    const finish = (res: FilePickAndUploadResult) => {
      if (settled) return;
      settled = true;
      activeBrowserUploads.delete(requestId);
      resolve(res);
    };

    if (typeof XMLHttpRequest === 'undefined') {
      finish({
        requestId,
        cancelled: false,
        ok: false,
        error: 'network_error',
        fileName: primaryFileName,
        mimeType: primaryMimeType,
        sizeBytes: totalSizeBytes,
      });
      return;
    }

    const xhr = new XMLHttpRequest();
    activeBrowserUploads.set(requestId, {
      abort: () => {
        try {
          xhr.abort();
        } catch {
          // Ignore abort errors.
        }
        finish({ requestId, cancelled: true, ok: false });
      },
    });

    xhr.open('POST', uploadUrl, true);
    xhr.setRequestHeader('Accept', 'application/json');
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);

    xhr.upload.onprogress = (evt) => {
      const total = evt.lengthComputable && evt.total > 0 ? evt.total : totalSizeBytes;
      const loaded = Math.max(0, evt.loaded);
      const percent = total > 0 ? Math.max(0, Math.min(100, Math.round((loaded / total) * 100))) : 0;
      onProgress({
        requestId,
        loadedBytes: loaded,
        totalBytes: total,
        percent,
        ...(stageIds?.[0] ? { stageId: stageIds[0] } : {}),
        fileIndex: 0,
        fileCount: files.length,
      });
    };

    xhr.onabort = () => finish({ requestId, cancelled: true, ok: false });
    xhr.onerror = () =>
      finish({
        requestId,
        cancelled: false,
        ok: false,
        error: 'network_error',
        fileName: primaryFileName,
        mimeType: primaryMimeType,
        sizeBytes: totalSizeBytes,
      });

    xhr.onload = () => {
      onProgress({
        requestId,
        loadedBytes: totalSizeBytes,
        totalBytes: totalSizeBytes,
        percent: 100,
        ...(stageIds?.[0] ? { stageId: stageIds[0] } : {}),
        fileIndex: Math.max(0, files.length - 1),
        fileCount: files.length,
      });
      const rawText = typeof xhr.responseText === 'string' ? xhr.responseText : '';
      let parsedBody: unknown = null;
      if (rawText) {
        try {
          parsedBody = JSON.parse(rawText);
        } catch {
          parsedBody = rawText;
        }
      }
      const ok = xhr.status >= 200 && xhr.status < 300;
      if (!ok) {
        const bodyObj =
          parsedBody && typeof parsedBody === 'object'
            ? (parsedBody as Record<string, unknown>)
            : null;
        const errMsg =
          (typeof bodyObj?.message === 'string' && bodyObj.message.trim()) ||
          (typeof bodyObj?.error === 'string' && bodyObj.error.trim()) ||
          (xhr.status === 413 ? 'file_too_large' : `http_${xhr.status}`);
        finish({
          requestId,
          cancelled: false,
          ok: false,
          status: xhr.status,
          error: errMsg,
          fileName: primaryFileName,
          mimeType: primaryMimeType,
          sizeBytes: totalSizeBytes,
          body: parsedBody,
        });
        return;
      }
      finish({
        requestId,
        cancelled: false,
        ok: true,
        status: xhr.status,
        fileName: primaryFileName,
        mimeType: primaryMimeType,
        sizeBytes: totalSizeBytes,
        body: parsedBody,
      });
    };

    try {
      xhr.send(formData);
    } catch (err: unknown) {
      finish({
        requestId,
        cancelled: false,
        ok: false,
        error: err instanceof Error && err.message ? err.message : 'network_error',
        fileName: primaryFileName,
        mimeType: primaryMimeType,
        sizeBytes: totalSizeBytes,
      });
    }
  });
}

export async function stageMediaPickInBrowser(
  req: StageMediaPickRequest,
): Promise<StageMediaPickResult> {
  const maxFiles = isPhotoAndVideoAccept(req.accept) ? req.maxFiles : Math.min(req.maxFiles, 1);
  const files = await pickFilesViaBrowser(req.accept, maxFiles);
  if (files.length === 0) return { requestId: req.requestId, cancelled: true, ok: false };
  const err = validateBrowserFiles(files, req.requestId, req.maxSizeBytes);
  if (err) return { requestId: req.requestId, cancelled: false, ok: false, error: err.error };

  const items: StagedMediaItem[] = [];
  for (const file of files) {
    const fileName = file.name || 'file';
    const mimeType = file.type || 'application/octet-stream';
    const kind = classifyBrowserMediaKind(mimeType, fileName);
    const stageId = `stg-${Date.now()}-${++browserStageSeq}`;
    let previewUrl: string | undefined;
    let dims: { width?: number; height?: number } = {};
    if (kind === 'image' || kind === 'video') {
      try {
        previewUrl = URL.createObjectURL(file);
        if (kind === 'image') dims = await probeImageDimensions(previewUrl);
      } catch {
        previewUrl = undefined;
      }
    }
    const item: StagedMediaItem = {
      stageId,
      fileName,
      mimeType,
      sizeBytes: file.size,
      kind,
      ...(previewUrl ? { previewUrl } : {}),
      ...dims,
    };
    stagedBrowserEntries.set(stageId, { file, previewUrl, item });
    items.push(item);
  }
  return { requestId: req.requestId, cancelled: false, ok: true, items };
}

export async function uploadStagedMediaInBrowser(
  req: UploadStagedMediaRequest,
  onProgress: (payload: UploadProgressPayload) => void,
): Promise<FilePickAndUploadResult> {
  const files: File[] = [];
  const resolvedIds: string[] = [];
  for (const id of req.stageIds) {
    const entry = stagedBrowserEntries.get(id);
    if (entry) {
      files.push(entry.file);
      resolvedIds.push(id);
    }
  }
  if (files.length === 0) {
    return { requestId: req.requestId, cancelled: false, ok: false, error: 'staged_media_not_found' };
  }
  const err = validateBrowserFiles(files, req.requestId, req.maxSizeBytes);
  if (err) return err;

  const result = await uploadBrowserFilesWithXhr({
    requestId: req.requestId,
    uploadUrl: req.uploadUrl,
    token: req.token,
    fieldName: req.fieldName,
    extraFields: req.extraFields,
    files,
    stageIds: resolvedIds,
    onProgress,
  });
  if (result.ok) discardStagedMediaInBrowser(resolvedIds);
  return result;
}

export function cancelUploadInBrowser(requestId: string): { ok: boolean; cancelled: boolean } {
  const active = activeBrowserUploads.get(requestId.trim());
  if (!active) return { ok: false, cancelled: false };
  active.abort();
  return { ok: true, cancelled: true };
}

export function discardStagedMediaInBrowser(stageIds: string[]): { ok: boolean } {
  for (const rawId of stageIds) {
    const id = rawId.trim();
    const entry = stagedBrowserEntries.get(id);
    if (entry) {
      stagedBrowserEntries.delete(id);
      if (entry.previewUrl) {
        try {
          URL.revokeObjectURL(entry.previewUrl);
        } catch {
          // Ignore revoke errors.
        }
      }
    }
  }
  return { ok: true };
}

export async function pickAndUploadFileInBrowser(
  req: FilePickAndUploadRequest,
  onProgress: (payload: UploadProgressPayload) => void,
): Promise<FilePickAndUploadResult> {
  const allowMultiple = shouldAllowMultipleBrowserFiles(req);
  const files = await pickFilesViaBrowser(req.accept, allowMultiple ? MAX_MULTI_UPLOAD_FILES : 1);
  if (files.length === 0) return { requestId: req.requestId, cancelled: true, ok: false };
  const err = validateBrowserFiles(files, req.requestId, req.maxSizeBytes);
  if (err) return err;
  return uploadBrowserFilesWithXhr({
    requestId: req.requestId,
    uploadUrl: req.uploadUrl,
    token: req.token,
    fieldName: req.fieldName,
    extraFields: req.extraFields,
    files,
    onProgress,
  });
}

export async function downloadFileInBrowser(req: FileDownloadRequest): Promise<FileDownloadResult> {
  const headers: Record<string, string> = {};
  if (req.token) headers.Authorization = `Bearer ${req.token}`;
  try {
    const response = await fetch(req.url, { method: 'GET', headers });
    if (!response.ok) return { ok: false, error: `http_${response.status}` };
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = req.filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    return { ok: true };
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error && err.message ? err.message : 'download_failed',
    };
  }
}
