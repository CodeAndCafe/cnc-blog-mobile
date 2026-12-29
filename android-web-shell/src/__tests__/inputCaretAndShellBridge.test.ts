import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clampGraphemeOffset,
  createInputCaretController,
  deleteGraphemeBeforeSelection,
  scrollInputCaretIntoView,
  syncTextareaAutoGrow,
} from '../input/inputCaretBridge';
import {
  cancelUploadInBrowser,
  deliverFileUploadResult,
  deliverStagedMediaResult,
  deliverUploadProgress,
  discardStagedMediaInBrowser,
  parseStageMediaPickRequest,
  parseUploadStagedMediaRequest,
  requestNativeCancelUpload,
  requestNativeFilePickAndUpload,
  requestNativeStageMediaPick,
  requestNativeUploadStagedMedia,
  setUploadProgressListener,
  type AndroidFileBridgeLike,
  type UploadProgressPayload,
} from '../file/fileBridgeHelper';
import { detectShadowChatSurfaceActive } from '../shell/hostRuntimeHooks';
import { computeBottomSlotHeightDp } from '../shell/keyboardMetrics';
import { appStorageGet, appStorageRemove, appStorageSet, isValidAppStorageKey } from '../shell/storageAndCache';

describe('android-web-shell inputCaretBridge, storage, slot math, and cancellable media bridge', () => {
  afterEach(() => {
    setUploadProgressListener(null);
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('deletes single grapheme clusters cleanly across ZWJ family, skin-tone, flag, VS16, and Vietnamese combining marks', () => {
    // ZWJ family emoji (11 UTF-16 code units)
    const family = '👨‍👩‍👧‍👦';
    expect(deleteGraphemeBeforeSelection(`Hi ${family}`, 3 + family.length)).toEqual({
      nextValue: 'Hi ',
      nextCaret: 3,
      deleted: family,
    });

    // Skin-tone modifier (4 UTF-16 code units)
    const thumbs = '👍🏽';
    expect(deleteGraphemeBeforeSelection(`Ok ${thumbs}!`, 3 + thumbs.length)).toEqual({
      nextValue: 'Ok !',
      nextCaret: 3,
      deleted: thumbs,
    });

    // Regional indicator flag 🇻🇳
    const flag = '🇻🇳';
    expect(deleteGraphemeBeforeSelection(`Go ${flag}`, 3 + flag.length)).toEqual({
      nextValue: 'Go ',
      nextCaret: 3,
      deleted: flag,
    });

    // Heart with VS16 (❤️ = 2 UTF-16 units)
    const heart = '❤️';
    expect(deleteGraphemeBeforeSelection(`A${heart}B`, 1 + heart.length)).toEqual({
      nextValue: 'AB',
      nextCaret: 1,
      deleted: heart,
    });

    // Decomposed Vietnamese combining mark sequence e + circumflex + dot below
    const decomposed = 'Vi\u0065\u0302\u0323t';
    const res = deleteGraphemeBeforeSelection(decomposed, 5);
    expect(res.nextValue).toBe('Vit');
    expect(res.nextCaret).toBe(2);

    // Mid-surrogate offset clamps safely without splitting emoji
    const text = 'A😀B';
    expect(clampGraphemeOffset(text, 2, 'start')).toBe(1);
    expect(clampGraphemeOffset(text, 2, 'end')).toBe(3);
  });

  it('supports multiline textarea forceSync Vietnamese Gboard clear, grapheme deleteBackward, auto-grow, and safe touch focus preservation without blocking tray search inputs', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const sr = host.attachShadow({ mode: 'open' });

    const wrap = document.createElement('div');
    wrap.className = 'chat-composer-input-wrap';
    const textareaHost = document.createElement('div');
    textareaHost.id = 'chat-message-input';
    const taShadow = textareaHost.attachShadow({ mode: 'open' });
    const textarea = document.createElement('textarea');
    textarea.id = 'input';
    textarea.value = 'Xin chào 👨‍👩‍👧‍👦';
    taShadow.appendChild(textarea);
    wrap.appendChild(textareaHost);
    sr.appendChild(wrap);

    const tray = document.createElement('div');
    tray.className = 'chat-inline-tray';
    const searchInput = document.createElement('input');
    searchInput.className = 'chat-tray-search-input';
    const backspaceBtn = document.createElement('div');
    backspaceBtn.className = 'chat-inline-tray-backspace-btn';
    tray.appendChild(searchInput);
    tray.appendChild(backspaceBtn);
    sr.appendChild(tray);

    Object.defineProperty(textarea, 'scrollHeight', { configurable: true, get: () => 96 });
    Object.defineProperty(textarea, 'clientHeight', { configurable: true, get: () => 48 });

    const controller = createInputCaretController({
      getRoot: () => host.shadowRoot,
      getShadowHost: () => host,
    });
    controller.attach();

    try {
      // 1. Auto-grow clamps cleanly to [40, 128] and collapses empty textarea straight to minHeightPx with rows=1 & border-box
      expect(syncTextareaAutoGrow(textarea, 40, 128)).toBe(96);
      expect(textarea.style.height).toBe('96px');
      expect(textarea.style.boxSizing).toBe('border-box');
      expect(textarea.rows).toBe(1);

      const savedVal = textarea.value;
      textarea.value = '';
      expect(syncTextareaAutoGrow(textarea, 44, 128)).toBe(44);
      expect(textarea.style.height).toBe('44px');
      expect(textarea.style.overflowY).toBe('hidden');
      textarea.value = savedVal;

      // 2. Enter none mode and delete ZWJ grapheme cleanly
      textarea.focus();
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      controller.setCaretMode({
        selector: '#chat-message-input',
        inputMode: 'none',
        keepFocus: true,
      });

      const delRes = controller.deleteBackward({ selector: '#chat-message-input' });
      expect(delRes.ok).toBe(true);
      expect(delRes.value).toBe('Xin chào ');
      expect(textarea.value).toBe('Xin chào ');

      // 3. pointerdown on backspace button prevents focus theft; pointerdown on tray search input does NOT!
      const bsPointer = new window.Event('pointerdown', {
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      backspaceBtn.dispatchEvent(bsPointer);
      expect(bsPointer.defaultPrevented).toBe(true);

      const searchPointer = new window.Event('pointerdown', {
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      searchInput.dispatchEvent(searchPointer);
      expect(searchPointer.defaultPrevented).toBe(false);

      // 4. Vietnamese Gboard/Telex composition active -> forceSync clear empties DOM value completely!
      controller.setCaretMode({ selector: '#chat-message-input', inputMode: 'text', keepFocus: true });
      textarea.dispatchEvent(new window.Event('compositionstart'));
      textarea.value = 'tiếng việ';
      const clearRes = controller.syncCaret({
        selector: '#chat-message-input',
        value: '',
        selectionStart: 0,
        selectionEnd: 0,
        forceSync: true,
      });
      expect(clearRes.ok).toBe(true);
      expect(textarea.value).toBe('');
      expect(textarea.selectionStart).toBe(0);

      // 5. Multiline scrollInputCaretIntoView scrolls to top on 0 and bottom on end
      textarea.value = 'line1\nline2\nline3\nline4\nline5';
      scrollInputCaretIntoView(textarea, textarea.value.length);
      expect(textarea.scrollTop).toBe(96);
      scrollInputCaretIntoView(textarea, 0);
      expect(textarea.scrollTop).toBe(0);
    } finally {
      controller.detach();
      host.remove();
    }
  });

  it('persists app KV keys through AndroidBridge and localStorage while never exposing secrets via storage.get', () => {
    const store = new Map<string, string>();
    const mockBridge = {
      getInitialPropsJson: () => '{}',
      getStorage: (k: string) => store.get(k) ?? null,
      setStorage: (k: string, v: string) => {
        store.set(k, v);
      },
      removeStorage: (k: string) => {
        store.delete(k);
      },
      openRauthySso: () => {},
      setCanGoBack: () => {},
      setTheme: () => {},
    };

    expect(isValidAppStorageKey('chat_drafts_v1')).toBe(true);
    expect(isValidAppStorageKey('chat_recent_emojis')).toBe(true);
    expect(isValidAppStorageKey('token')).toBe(false);
    expect(isValidAppStorageKey('userId')).toBe(false);

    expect(appStorageSet(mockBridge, 'chat_drafts_v1', '{"c1":"hello"}')).toBe(true);
    expect(appStorageGet(mockBridge, 'chat_drafts_v1')).toEqual({
      ok: true,
      value: '{"c1":"hello"}',
    });
    expect(appStorageGet(mockBridge, 'token')).toEqual({ ok: false, value: null });

    expect(appStorageRemove(mockBridge, 'chat_drafts_v1')).toBe(true);
    expect(appStorageGet(mockBridge, 'chat_drafts_v1')).toEqual({ ok: true, value: null });
  });

  it('handles staged media pick, live progress events, and true cancelUpload on native bridge', async () => {
    const progressEvents: UploadProgressPayload[] = [];
    setUploadProgressListener((p) => progressEvents.push(p));

    const bridge: AndroidFileBridgeLike = {
      stageMediaPick: vi.fn(() => true),
      uploadStagedMedia: vi.fn(() => true),
      pickAndUploadFile: vi.fn(() => true),
      cancelUpload: vi.fn(() => true),
    };

    // 1. Stage media pick
    const stageReq = parseStageMediaPickRequest({
      requestId: 'stg-req-1',
      accept: 'image/*,video/*',
      maxFiles: 3,
    });
    const stagePromise = requestNativeStageMediaPick(bridge, stageReq);
    deliverStagedMediaResult(
      JSON.stringify({
        requestId: 'stg-req-1',
        cancelled: false,
        ok: true,
        items: [
          {
            stageId: 'stg-item-1',
            fileName: 'photo.jpg',
            mimeType: 'image/jpeg',
            sizeBytes: 50_000,
            kind: 'image',
            previewUrl: 'data:image/jpeg;base64,AAAA',
            width: 800,
            height: 600,
          },
        ],
      }),
    );
    const staged = await stagePromise;
    expect(staged.ok).toBe(true);
    expect(staged.items).toHaveLength(1);
    expect(staged.items?.[0].stageId).toBe('stg-item-1');

    // 2. Upload staged media + receive progress + cancel mid-flight
    const uploadReq = parseUploadStagedMediaRequest({
      requestId: 'up-cancel-1',
      stageIds: ['stg-item-1'],
      uploadUrl: 'https://api.codeandcafe.com/api/chat/conversations/c1/attachments',
    });
    expect(uploadReq).not.toBeNull();
    const uploadPromise = requestNativeUploadStagedMedia(bridge, uploadReq!);

    deliverUploadProgress(
      JSON.stringify({
        requestId: 'up-cancel-1',
        loadedBytes: 25_000,
        totalBytes: 50_000,
        percent: 50,
        stageId: 'stg-item-1',
        fileIndex: 0,
        fileCount: 1,
      }),
    );
    expect(progressEvents).toHaveLength(1);
    expect(progressEvents[0].percent).toBe(50);

    const cancelRes = requestNativeCancelUpload(bridge, 'up-cancel-1');
    expect(cancelRes).toEqual({ ok: true, cancelled: true });
    const uploadRes = await uploadPromise;
    expect(uploadRes).toEqual({ requestId: 'up-cancel-1', cancelled: true, ok: false });

    // 3. Legacy direct pickAndUpload still resolves cleanly
    const legacyPromise = requestNativeFilePickAndUpload(bridge, {
      requestId: 'legacy-1',
      uploadUrl: 'https://api.codeandcafe.com/api/upload/images',
      fieldName: 'file',
      accept: 'image/*',
      maxSizeBytes: 10_000_000,
    });
    deliverFileUploadResult(
      JSON.stringify({
        requestId: 'legacy-1',
        cancelled: false,
        ok: true,
        status: 200,
        fileName: 'cover.png',
      }),
    );
    expect((await legacyPromise).ok).toBe(true);

    // 4. Slot math maintains 0px double-crush
    for (const liveIme of [300, 200, 100, 0]) {
      const slot = computeBottomSlotHeightDp(liveIme, 300, true);
      expect(slot.slotHeightDp).toBe(300);
      expect(liveIme + slot.extraTrayHeightDp).toBe(300);
    }

    // 5. Browser cancel/discard safety on missing IDs
    expect(cancelUploadInBrowser('missing-id')).toEqual({ ok: false, cancelled: false });
    expect(discardStagedMediaInBrowser(['missing-stage'])).toEqual({ ok: true });
  });

  it('detects active chat thread, composer, open tray, and bubble surfaces in shadowRoot to suppress WinterSnowfallOverlay', () => {
    const fakeLynxView = document.createElement('div');
    const sr = fakeLynxView.attachShadow({ mode: 'open' });
    const home = document.createElement('div');
    home.className = 'home-screen';
    sr.appendChild(home);

    // On Blog / Home: snowfall NOT suppressed
    expect(detectShadowChatSurfaceActive(fakeLynxView as never)).toBe(false);

    // Inside active chat thread: snowfall suppressed
    const thread = document.createElement('div');
    thread.className = 'chat-thread-shell';
    sr.appendChild(thread);
    expect(detectShadowChatSurfaceActive(fakeLynxView as never)).toBe(true);
    thread.remove();
    expect(detectShadowChatSurfaceActive(fakeLynxView as never)).toBe(false);

    // Open inline emoji tray: snowfall suppressed
    const tray = document.createElement('div');
    tray.className = 'chat-inline-tray chat-inline-tray--open';
    sr.appendChild(tray);
    expect(detectShadowChatSurfaceActive(fakeLynxView as never)).toBe(true);
    tray.remove();

    // Closed inline tray alone (outside chat): snowfall NOT suppressed
    const closedTray = document.createElement('div');
    closedTray.className = 'chat-inline-tray chat-inline-tray--closed';
    sr.appendChild(closedTray);
    expect(detectShadowChatSurfaceActive(fakeLynxView as never)).toBe(false);
  });
});
