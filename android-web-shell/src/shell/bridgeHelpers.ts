import type { LynxViewElement } from '@lynx-js/web-core/client';
import {
  DEFAULT_CHAT_INPUT_SELECTOR,
  type InputCaretController,
} from '../input/inputCaretBridge';
import type { MediaViewerItem } from '../media/mediaBridgeTypes';
import { parseBubbleStatus } from './bootProps';
import { blurFocusedElements } from './keyboardMetrics';
import type { ExtendedAndroidBridge, NativeChatBubbleStatus } from './shellTypes';
import { fallbackCopyToClipboard, isSafeHttpsUrl } from './themeSurface';

type CallRingtoneModule = typeof import('../call/callRingtone');
type FileBridgeModule = typeof import('../file/fileBridgeHelper');
type UploadProgressListener = (payload: {
  requestId: string;
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  stageId?: string;
  fileIndex?: number;
  fileCount?: number;
}) => void;

let ringtoneModulePromise: Promise<CallRingtoneModule> | null = null;
let fileBridgeModulePromise: Promise<FileBridgeModule> | null = null;
let pendingUploadProgressListener: UploadProgressListener | null = null;

function loadRingtoneModule(): Promise<CallRingtoneModule> {
  if (!ringtoneModulePromise) {
    ringtoneModulePromise = import('../call/callRingtone');
  }
  return ringtoneModulePromise;
}

export function loadFileBridgeModule(): Promise<FileBridgeModule> {
  if (!fileBridgeModulePromise) {
    fileBridgeModulePromise = import('../file/fileBridgeHelper').then((mod) => {
      mod.setUploadProgressListener(pendingUploadProgressListener);
      return mod;
    });
  }
  return fileBridgeModulePromise;
}

export function isFileBridgeModuleLoaded(): boolean {
  return fileBridgeModulePromise !== null;
}

export function lazyStartIncomingRingtone(): void {
  void loadRingtoneModule().then((mod) => mod.startIncomingRingtone());
}

export function lazyStopCallTone(): void {
  if (!ringtoneModulePromise) return;
  void ringtoneModulePromise.then((mod) => mod.stopCallTone());
}

export function lazyDeliverFileUploadResult(payloadJson: string): void {
  void loadFileBridgeModule().then((mod) => mod.deliverFileUploadResult(payloadJson));
}

export function lazyDeliverStagedMediaResult(payloadJson: string): void {
  void loadFileBridgeModule().then((mod) => mod.deliverStagedMediaResult(payloadJson));
}

export function lazyDeliverUploadProgress(payloadJson: string): void {
  if (!fileBridgeModulePromise) return;
  void fileBridgeModulePromise.then((mod) => mod.deliverUploadProgress(payloadJson));
}

export function lazySetUploadProgressListener(listener: UploadProgressListener | null): void {
  pendingUploadProgressListener = listener;
  // Never eagerly import fileBridgeHelper.ts on boot just to register a listener.
  // Forward immediately only if a file bridge action has already loaded the module.
  if (fileBridgeModulePromise) {
    void fileBridgeModulePromise.then((mod) => mod.setUploadProgressListener(listener));
  }
}

export async function lazyFilePickAndUpload(
  bridge: ExtendedAndroidBridge | undefined,
  data: Record<string, unknown> | undefined,
) {
  const mod = await loadFileBridgeModule();
  const req = mod.parseFilePickAndUploadRequest(data);
  if (!req) {
    return {
      requestId: typeof data?.requestId === 'string' ? data.requestId : '',
      cancelled: false,
      ok: false,
      error: 'invalid_url',
    };
  }
  if (bridge && typeof bridge.pickAndUploadFile === 'function') {
    return mod.requestNativeFilePickAndUpload(bridge, req);
  }
  return mod.pickAndUploadFileInBrowser(req);
}

export async function lazyStageMediaPick(
  bridge: ExtendedAndroidBridge | undefined,
  data: Record<string, unknown> | undefined,
) {
  const mod = await loadFileBridgeModule();
  const req = mod.parseStageMediaPickRequest(data);
  if (bridge && typeof bridge.stageMediaPick === 'function') {
    return mod.requestNativeStageMediaPick(bridge, req);
  }
  return mod.stageMediaPickInBrowser(req);
}

export async function lazyUploadStagedMedia(
  bridge: ExtendedAndroidBridge | undefined,
  data: Record<string, unknown> | undefined,
) {
  const mod = await loadFileBridgeModule();
  const req = mod.parseUploadStagedMediaRequest(data);
  if (!req) {
    return {
      requestId: typeof data?.requestId === 'string' ? data.requestId : '',
      cancelled: false,
      ok: false,
      error: 'invalid_request',
    };
  }
  if (bridge && typeof bridge.uploadStagedMedia === 'function') {
    return mod.requestNativeUploadStagedMedia(bridge, req);
  }
  return mod.uploadStagedMediaInBrowser(req);
}

export async function lazyCancelUpload(
  bridge: ExtendedAndroidBridge | undefined,
  data: Record<string, unknown> | undefined,
): Promise<{ ok: boolean; cancelled: boolean }> {
  const requestId =
    typeof data?.requestId === 'string'
      ? data.requestId.trim()
      : typeof data?.uploadId === 'string'
        ? data.uploadId.trim()
        : '';
  if (!requestId) return { ok: false, cancelled: false };
  const mod = await loadFileBridgeModule();
  if (bridge && typeof bridge.cancelUpload === 'function') {
    return mod.requestNativeCancelUpload(bridge, requestId);
  }
  return mod.cancelUploadInBrowser(requestId);
}

export async function lazyDiscardStagedMedia(
  bridge: ExtendedAndroidBridge | undefined,
  data: Record<string, unknown> | undefined,
): Promise<{ ok: boolean }> {
  const stageIds = Array.isArray(data?.stageIds)
    ? data.stageIds
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        .map((id) => id.trim())
    : [];
  if (stageIds.length === 0) return { ok: false };
  const mod = await loadFileBridgeModule();
  if (bridge && typeof bridge.discardStagedMedia === 'function') {
    return mod.requestNativeDiscardStagedMedia(bridge, stageIds);
  }
  return mod.discardStagedMediaInBrowser(stageIds);
}

export async function lazyFileDownload(
  bridge: ExtendedAndroidBridge | undefined,
  data: Record<string, unknown> | undefined,
): Promise<{ ok: boolean; error?: string }> {
  const mod = await loadFileBridgeModule();
  const req = mod.parseFileDownloadRequest(data);
  if (!req) {
    return { ok: false, error: 'invalid_url' };
  }
  if (bridge && typeof bridge.downloadFile === 'function') {
    const ok = Boolean(bridge.downloadFile(JSON.stringify(req)));
    return { ok, ...(ok ? {} : { error: 'download_failed' }) };
  }
  return mod.downloadFileInBrowser(req);
}

export async function lazyDownloadMediaItem(
  bridge: ExtendedAndroidBridge | undefined,
  item: MediaViewerItem,
): Promise<{ ok: boolean; error?: string }> {
  return lazyFileDownload(bridge, {
    url: item.downloadUrl,
    filename: item.fileName,
    mimeType: item.mimeType,
    token: item.token,
  });
}

export function dispatchKeyboardHide(
  bridge: ExtendedAndroidBridge | undefined,
  lynxView: LynxViewElement | null,
  caretController: InputCaretController | null,
  data: Record<string, unknown> | undefined,
) {
  const selector =
    typeof data?.selector === 'string' && data.selector.trim()
      ? data.selector.trim()
      : DEFAULT_CHAT_INPUT_SELECTOR;
  if (data?.keepCaretFocus && caretController) {
    const hideKeepingFocus =
      bridge && typeof bridge.hideKeyboardKeepingFocus === 'function'
        ? () => {
            try {
              bridge.hideKeyboardKeepingFocus?.();
            } catch {
              // Ignore native IME hide errors.
            }
          }
        : bridge && typeof bridge.hideKeyboard === 'function'
          ? () => {
              try {
                bridge.hideKeyboard?.();
              } catch {
                // Ignore native IME hide errors.
              }
            }
          : undefined;
    return caretController.setCaretMode({
      selector,
      inputMode: 'none',
      keepFocus: true,
      dismissSoftKeyboard: true,
      value: typeof data?.value === 'string' ? data.value : undefined,
      selectionStart:
        typeof data?.selectionStart === 'number' ? data.selectionStart : undefined,
      selectionEnd:
        typeof data?.selectionEnd === 'number' ? data.selectionEnd : undefined,
      hideNativeKeyboard: hideKeepingFocus,
    });
  }
  blurFocusedElements(lynxView);
  if (bridge && typeof bridge.hideKeyboard === 'function') {
    try {
      bridge.hideKeyboard();
    } catch {
      // Ignore native IME hide errors.
    }
  }
  return { ok: true };
}

export function dispatchInputSetCaretMode(
  bridge: ExtendedAndroidBridge | undefined,
  caretController: InputCaretController | null,
  data: Record<string, unknown> | undefined,
) {
  const selector =
    typeof data?.selector === 'string' && data.selector.trim()
      ? data.selector.trim()
      : DEFAULT_CHAT_INPUT_SELECTOR;
  const inputMode = data?.inputMode === 'none' ? 'none' : 'text';
  const keepFocus = typeof data?.keepFocus === 'boolean' ? data.keepFocus : true;
  const dismissSoftKeyboardFlag = Boolean(data?.dismissSoftKeyboard);
  const hideNativeIme =
    dismissSoftKeyboardFlag &&
    keepFocus &&
    bridge &&
    typeof bridge.hideKeyboardKeepingFocus === 'function'
      ? () => {
          try {
            bridge.hideKeyboardKeepingFocus?.();
          } catch {
            // Ignore native IME hide errors.
          }
        }
      : dismissSoftKeyboardFlag && bridge && typeof bridge.hideKeyboard === 'function'
        ? () => {
            try {
              bridge.hideKeyboard?.();
            } catch {
              // Ignore native IME hide errors.
            }
          }
        : undefined;
  return (
    caretController?.setCaretMode({
      selector,
      inputMode,
      keepFocus,
      dismissSoftKeyboard: dismissSoftKeyboardFlag,
      reopenKeyboard: Boolean(data?.reopenKeyboard),
      preserveExistingSelection: Boolean(data?.preserveExistingSelection),
      value: typeof data?.value === 'string' ? data.value : undefined,
      selectionStart:
        typeof data?.selectionStart === 'number' ? data.selectionStart : undefined,
      selectionEnd:
        typeof data?.selectionEnd === 'number' ? data.selectionEnd : undefined,
      hideNativeKeyboard: hideNativeIme,
    }) ?? { ok: false }
  );
}

export function dispatchInputSyncCaret(
  caretController: InputCaretController | null,
  data: Record<string, unknown> | undefined,
) {
  const selector =
    typeof data?.selector === 'string' && data.selector.trim()
      ? data.selector.trim()
      : DEFAULT_CHAT_INPUT_SELECTOR;
  return (
    caretController?.syncCaret({
      selector,
      value: typeof data?.value === 'string' ? data.value : undefined,
      selectionStart: typeof data?.selectionStart === 'number' ? data.selectionStart : 0,
      selectionEnd: typeof data?.selectionEnd === 'number' ? data.selectionEnd : undefined,
      inputMode:
        data?.inputMode === 'none' || data?.inputMode === 'text' ? data.inputMode : undefined,
      keepFocus: typeof data?.keepFocus === 'boolean' ? data.keepFocus : true,
      scrollToCaret: typeof data?.scrollToCaret === 'boolean' ? data.scrollToCaret : true,
      force: Boolean(data?.force),
      forceSync: Boolean(data?.forceSync),
      autoGrow: Boolean(data?.autoGrow),
      minHeightPx: typeof data?.minHeightPx === 'number' ? data.minHeightPx : undefined,
      maxHeightPx: typeof data?.maxHeightPx === 'number' ? data.maxHeightPx : undefined,
    }) ?? { ok: false }
  );
}

export function dispatchInputDeleteBackwardGrapheme(
  caretController: InputCaretController | null,
  data: Record<string, unknown> | undefined,
) {
  const selector =
    typeof data?.selector === 'string' && data.selector.trim()
      ? data.selector.trim()
      : DEFAULT_CHAT_INPUT_SELECTOR;
  return (
    caretController?.deleteBackward({
      selector,
      inputMode:
        data?.inputMode === 'none' || data?.inputMode === 'text' ? data.inputMode : undefined,
      keepFocus: typeof data?.keepFocus === 'boolean' ? data.keepFocus : true,
      scrollToCaret: typeof data?.scrollToCaret === 'boolean' ? data.scrollToCaret : true,
    }) ?? { ok: false }
  );
}

export function dispatchShareNative(
  bridge: ExtendedAndroidBridge | undefined,
  data: Record<string, unknown> | undefined,
) {
  const title = typeof data?.title === 'string' ? data.title.trim() : '';
  const text = typeof data?.text === 'string' ? data.text.trim() : '';
  const url = typeof data?.url === 'string' ? data.url.trim() : '';
  if (url && !isSafeHttpsUrl(url)) {
    return { shared: false };
  }
  if (!title && !text && !url) {
    return { shared: false };
  }
  if (bridge && typeof bridge.shareText === 'function') {
    return { shared: Boolean(bridge.shareText(title, text, url)) };
  }
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    void navigator.share({ title, text: text || title, url }).catch(() => {});
    return { shared: true };
  }
  const copied = fallbackCopyToClipboard(url || text || title);
  return { shared: copied, copiedFallback: true };
}

export function dispatchClipboardWrite(
  bridge: ExtendedAndroidBridge | undefined,
  data: Record<string, unknown> | undefined,
) {
  const text = typeof data?.text === 'string' ? data.text.trim() : '';
  if (!text) {
    return { copied: false };
  }
  if (bridge && typeof bridge.copyToClipboard === 'function') {
    return { copied: Boolean(bridge.copyToClipboard(text)) };
  }
  return { copied: fallbackCopyToClipboard(text) };
}

export function buildSyncBubbleMetadataPayload(
  data: Record<string, unknown> | undefined,
): string | null {
  const conversationId =
    typeof data?.conversationId === 'string' ? data.conversationId.trim() : '';
  if (!conversationId) return null;
  return JSON.stringify({
    conversationId,
    title: typeof data?.title === 'string' ? data.title : '',
    senderName: typeof data?.senderName === 'string' ? data.senderName : '',
    ...(typeof data?.avatarUrl === 'string' && data.avatarUrl.trim().length > 0
      ? { avatarUrl: data.avatarUrl.trim() }
      : {}),
    isGroup: Boolean(data?.isGroup),
    ...(typeof data?.unreadCount === 'number' && Number.isFinite(data.unreadCount)
      ? { unreadCount: Math.max(0, Math.round(data.unreadCount)) }
      : {}),
  });
}

export function buildShowChatBubblePayload(
  data: Record<string, unknown> | undefined,
): string | null {
  const conversationId =
    typeof data?.conversationId === 'string' ? data.conversationId.trim() : '';
  if (!conversationId) return null;
  return JSON.stringify({
    conversationId,
    title: typeof data?.title === 'string' ? data.title : '',
    senderName: typeof data?.senderName === 'string' ? data.senderName : '',
    messageText: typeof data?.messageText === 'string' ? data.messageText : '',
    ...(typeof data?.avatarUrl === 'string' && data.avatarUrl.trim().length > 0
      ? { avatarUrl: data.avatarUrl.trim() }
      : {}),
    isGroup: Boolean(data?.isGroup),
    autoExpand: Boolean(data?.autoExpand),
    ...(typeof data?.unreadCount === 'number' && Number.isFinite(data.unreadCount)
      ? { unreadCount: Math.max(0, Math.round(data.unreadCount)) }
      : {}),
    ...(typeof data?.timestampMs === 'number' && Number.isFinite(data.timestampMs)
      ? { timestampMs: data.timestampMs }
      : {}),
  });
}

export function readBubbleStatusAfterSystemToggle(
  bridge: ExtendedAndroidBridge,
  applied: boolean,
  enabled: boolean,
): { enabled: boolean; status?: NativeChatBubbleStatus } {
  let status: NativeChatBubbleStatus | undefined;
  if (typeof bridge.getBubbleStatus === 'function') {
    try {
      status = parseBubbleStatus(bridge.getBubbleStatus());
    } catch {
      status = undefined;
    }
  }
  return {
    enabled: applied ? enabled : !enabled,
    ...(status ? { status } : {}),
  };
}
