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
  if (tokens.length === 0) {
    return false;
  }
  let hasImage = false;
  let hasVideo = false;
  for (const token of tokens) {
    if (token === '*' || token === '*/*') {
      return false;
    }
    if (token.startsWith('image/')) {
      hasImage = true;
    } else if (token.startsWith('video/')) {
      hasVideo = true;
    } else {
      return false;
    }
  }
  return hasImage && hasVideo;
}

export function shouldAllowMultipleBrowserFiles(
  req: Pick<FilePickAndUploadRequest, 'accept' | 'uploadUrl'>,
): boolean {
  if (isPhotoAndVideoAccept(req.accept)) {
    return true;
  }
  return req.uploadUrl.includes('/attachments');
}

type UploadWaiter = (result: FilePickAndUploadResult) => void;
const pendingUploadWaiters = new Map<string, UploadWaiter>();
let fallbackRequestSeq = 0;

function isAllowedBrowserUrl(raw: string): boolean {
  const trimmed = raw.trim();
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

function sanitizeDownloadFilename(raw: string): string {
  const cleaned = raw.replace(/[\r\n\0/\\:*?"<>|]+/g, '_').trim();
  return cleaned.length > 0 ? cleaned.slice(0, 180) : 'download';
}

export function parseFilePickAndUploadRequest(
  data: Record<string, unknown> | undefined,
): FilePickAndUploadRequest | null {
  if (!data || typeof data !== 'object') {
    return null;
  }
  const uploadUrl = typeof data.uploadUrl === 'string' ? data.uploadUrl.trim() : '';
  if (!uploadUrl || !isAllowedBrowserUrl(uploadUrl)) {
    return null;
  }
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

  let extraFields: Record<string, string> | undefined;
  if (data.extraFields && typeof data.extraFields === 'object' && !Array.isArray(data.extraFields)) {
    const cleanedFields: Record<string, string> = {};
    for (const [key, value] of Object.entries(data.extraFields as Record<string, unknown>)) {
      if (typeof key === 'string' && key.trim().length > 0 && typeof value === 'string') {
        cleanedFields[key] = value;
      }
    }
    if (Object.keys(cleanedFields).length > 0) {
      extraFields = cleanedFields;
    }
  }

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

export function parseFileDownloadRequest(
  data: Record<string, unknown> | undefined,
): FileDownloadRequest | null {
  if (!data || typeof data !== 'object') {
    return null;
  }
  const url = typeof data.url === 'string' ? data.url.trim() : '';
  if (!url || !isAllowedBrowserUrl(url)) {
    return null;
  }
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
      return {
        requestId: fallbackRequestId,
        cancelled: false,
        ok: false,
        error: 'invalid_result',
      };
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
    const body = obj.body;

    return {
      requestId,
      cancelled,
      ok,
      ...(status !== undefined ? { status } : {}),
      ...(error ? { error } : {}),
      ...(fileName ? { fileName } : {}),
      ...(mimeType ? { mimeType } : {}),
      ...(sizeBytes !== undefined ? { sizeBytes } : {}),
      ...(body !== undefined ? { body } : {}),
    };
  } catch {
    return {
      requestId: fallbackRequestId,
      cancelled: false,
      ok: false,
      error: 'invalid_result',
    };
  }
}

export function deliverFileUploadResult(payloadJson: string | Record<string, unknown>): void {
  const parsed = parseFilePickAndUploadResult(payloadJson);
  if (!parsed.requestId) {
    return;
  }
  const waiter = pendingUploadWaiters.get(parsed.requestId);
  if (!waiter) {
    return;
  }
  pendingUploadWaiters.delete(parsed.requestId);
  try {
    waiter(parsed);
  } catch {
    // Isolate callback errors
  }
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

  return new Promise<FilePickAndUploadResult>((resolve) => {
    let settled = false;
    const finish = (result: FilePickAndUploadResult) => {
      if (settled) {
        return;
      }
      settled = true;
      pendingUploadWaiters.delete(req.requestId);
      window.clearTimeout(timer);
      resolve(result);
    };

    const timer = window.setTimeout(() => {
      finish({
        requestId: req.requestId,
        cancelled: false,
        ok: false,
        error: 'timeout',
      });
    }, NATIVE_UPLOAD_TIMEOUT_MS);

    pendingUploadWaiters.set(req.requestId, finish);

    try {
      const started = Boolean(bridge.pickAndUploadFile?.(JSON.stringify(req)));
      if (!started) {
        finish({
          requestId: req.requestId,
          cancelled: false,
          ok: false,
          error: 'picker_launch_failed',
        });
      }
    } catch {
      finish({
        requestId: req.requestId,
        cancelled: false,
        ok: false,
        error: 'picker_launch_failed',
      });
    }
  });
}

function pickFilesViaBrowser(accept: string, allowMultiple: boolean): Promise<File[]> {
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
      if (input.parentNode) {
        input.parentNode.removeChild(input);
      }
    };

    const finish = (files: File[]) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve(files);
    };

    const handleChange = () => {
      const list = input.files ? Array.from(input.files) : [];
      finish(allowMultiple ? list.slice(0, MAX_MULTI_UPLOAD_FILES) : list.slice(0, 1));
    };

    const handleCancel = () => {
      finish([]);
    };

    const handleWindowFocus = () => {
      if (focusTimer !== null) {
        window.clearTimeout(focusTimer);
      }
      focusTimer = window.setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) {
          finish([]);
        }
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

export async function pickAndUploadFileInBrowser(
  req: FilePickAndUploadRequest,
): Promise<FilePickAndUploadResult> {
  const allowMultiple = shouldAllowMultipleBrowserFiles(req);
  const files = await pickFilesViaBrowser(req.accept, allowMultiple);
  if (files.length === 0) {
    return {
      requestId: req.requestId,
      cancelled: true,
      ok: false,
    };
  }

  const firstFile = files[0];
  const primaryFileName = firstFile.name || 'file';
  const primaryMimeType = firstFile.type || 'application/octet-stream';
  let totalSizeBytes = 0;

  for (const file of files) {
    const fName = file.name || 'file';
    const fMime = file.type || 'application/octet-stream';
    const fSize = file.size;

    if (fSize <= 0) {
      return {
        requestId: req.requestId,
        cancelled: false,
        ok: false,
        error: 'empty_file',
        fileName: fName,
        mimeType: fMime,
        sizeBytes: fSize,
      };
    }

    if (req.maxSizeBytes > 0 && fSize > req.maxSizeBytes) {
      return {
        requestId: req.requestId,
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
        requestId: req.requestId,
        cancelled: false,
        ok: false,
        error: 'total_too_large',
        fileName: fName,
        mimeType: fMime,
        sizeBytes: totalSizeBytes,
      };
    }
  }

  const formData = new FormData();
  if (req.extraFields) {
    for (const [key, value] of Object.entries(req.extraFields)) {
      formData.append(key, value);
    }
  }
  const fieldName = req.fieldName || 'file';
  for (const file of files) {
    formData.append(fieldName, file, file.name || 'file');
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (req.token) {
    headers.Authorization = `Bearer ${req.token}`;
  }

  try {
    const response = await fetch(req.uploadUrl, {
      method: 'POST',
      headers,
      body: formData,
    });
    const rawText = await response.text();
    let parsedBody: unknown = null;
    if (rawText) {
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        parsedBody = rawText;
      }
    }

    if (!response.ok) {
      const bodyObj =
        parsedBody && typeof parsedBody === 'object'
          ? (parsedBody as Record<string, unknown>)
          : null;
      const errMsg =
        (typeof bodyObj?.message === 'string' && bodyObj.message.trim()) ||
        (typeof bodyObj?.error === 'string' && bodyObj.error.trim()) ||
        (response.status === 413 ? 'file_too_large' : `http_${response.status}`);
      return {
        requestId: req.requestId,
        cancelled: false,
        ok: false,
        status: response.status,
        error: errMsg,
        fileName: primaryFileName,
        mimeType: primaryMimeType,
        sizeBytes: totalSizeBytes,
        body: parsedBody,
      };
    }

    return {
      requestId: req.requestId,
      cancelled: false,
      ok: true,
      status: response.status,
      fileName: primaryFileName,
      mimeType: primaryMimeType,
      sizeBytes: totalSizeBytes,
      body: parsedBody,
    };
  } catch (err: unknown) {
    return {
      requestId: req.requestId,
      cancelled: false,
      ok: false,
      error: err instanceof Error && err.message ? err.message : 'network_error',
      fileName: primaryFileName,
      mimeType: primaryMimeType,
      sizeBytes: totalSizeBytes,
    };
  }
}

export async function downloadFileInBrowser(req: FileDownloadRequest): Promise<FileDownloadResult> {
  const headers: Record<string, string> = {};
  if (req.token) {
    headers.Authorization = `Bearer ${req.token}`;
  }
  try {
    const response = await fetch(req.url, {
      method: 'GET',
      headers,
    });
    if (!response.ok) {
      return { ok: false, error: `http_${response.status}` };
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = req.filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
    }, 1000);
    return { ok: true };
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error && err.message ? err.message : 'download_failed',
    };
  }
}
