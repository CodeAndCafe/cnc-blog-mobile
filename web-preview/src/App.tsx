import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import {
  deliverCallPermissionsResult,
  isTerminalCallStatus,
  parseCallDeepLinkPayload,
  parseCallJoinSessionPayload,
  type CallActionRequestedPayload,
  type CallDeepLinkPayload,
  type CallJoinSessionPayload,
  type CallSessionStatePayload,
  type ChatCallDto,
} from '../../android-web-shell/src/call/callBridgeTypes';
import {
  createInputCaretController,
  type InputCaretController,
} from '../../android-web-shell/src/input/inputCaretBridge';
import {
  parseMediaViewerRequest,
  type MediaViewerItem,
  type MediaViewerState,
} from '../../android-web-shell/src/media/mediaBridgeTypes';
import { parseBubbleStatus } from '../../android-web-shell/src/shell/bootProps';
import {
  dispatchClipboardWrite,
  dispatchInputSetCaretMode,
  dispatchInputSyncCaret,
  dispatchKeyboardHide,
  dispatchShareNative,
  lazyDownloadMediaItem,
  lazyFileDownload,
  lazyFilePickAndUpload,
  lazyStartIncomingRingtone,
  lazyStopCallTone,
} from '../../android-web-shell/src/shell/bridgeHelpers';
import {
  applyActiveBubblesGlobalUpdate,
  applyBubbleStatusGlobalUpdate,
  attachSnowfallAndMediaListeners,
  createHostKeyboardAndViewportController,
} from '../../android-web-shell/src/shell/hostRuntimeHooks';
import {
  isEditableElementFocused,
  measureHostViewportHeight,
  normalizeMeasuredKeyboardDp,
  readStoredKeyboardHeightDp,
  syncKeyboardCssAndGlobal,
} from '../../android-web-shell/src/shell/keyboardMetrics';
import {
  ALLOWED_STORAGE_KEYS,
  KEYBOARD_METRICS_EVENT_NAME,
  SNOWFALL_EVENT_NAME,
  type LocaleCode,
  type NativeChatBubbleStatus,
  type ThemeMode,
  type ThemePreference,
  type ThemePresetId,
} from '../../android-web-shell/src/shell/shellTypes';
import {
  fallbackStorageRemove,
  fallbackStorageSet,
  postCacheClear,
  postCacheGet,
  postCacheRemove,
  postCacheSet,
} from '../../android-web-shell/src/shell/storageAndCache';
import {
  applySnowfallDomState,
  detectA11yFlags,
  isSafeHttpsUrl,
  normalizeLocale,
  normalizeThemeMode,
  normalizeThemePreference,
  normalizeThemePreset,
  parseSnowfallEnabled,
  PRESET_CANVAS,
  resolveTheme,
} from '../../android-web-shell/src/shell/themeSurface';
import { isWinterSnowSeason } from '../../android-web-shell/src/winter/winterSeason';
import {
  mockDismissBubble,
  mockOpenBubbleSettings,
  mockRequestNotificationPermission,
  mockSetSystemBubbleEnabled,
  mockShowBubble,
} from './preview/mockBubbleBridge';
import {
  BUNDLE_PATH,
  readPreviewInitialGlobalProps,
  resolvePreviewResource,
  type BundleStatus,
  type ViewportMode,
} from './preview/previewBoot';
import { PreviewHeader } from './preview/PreviewHeader';
import { usePreviewBoot } from './preview/usePreviewBoot';

const LiveKitCallOverlay = lazy(
  () => import('../../android-web-shell/src/call/LiveKitCallOverlay'),
);
const MediaViewerOverlay = lazy(
  () => import('../../android-web-shell/src/media/MediaViewerOverlay'),
);
const WinterSnowfallOverlay = lazy(
  () => import('../../android-web-shell/src/winter/WinterSnowfallOverlay'),
);

export function App() {
  const [mode, setMode] = useState<ViewportMode>('mobile');
  const [status, setStatus] = useState<BundleStatus>('loading');
  const [statusDetail, setStatusDetail] = useState<string>('Mounting main.web.bundle...');
  const [reloadKey, setReloadKey] = useState<number>(0);
  const [canGoBack, setCanGoBack] = useState<boolean>(false);
  const lynxViewRef = useRef<LynxViewElement | null>(null);
  const inputCaretControllerRef = useRef<InputCaretController | null>(null);

  const bootConfig = useMemo(() => readPreviewInitialGlobalProps(), [reloadKey]);
  const initialProps = bootConfig.props;
  const initialPropsJson = useMemo(() => JSON.stringify(initialProps), [initialProps]);
  const [viewportTheme, setViewportTheme] = useState<ThemeMode>(initialProps.theme);
  const [viewportPreset, setViewportPreset] = useState<ThemePresetId>(initialProps.themePreset);
  const [snowfallEnabled, setSnowfallEnabled] = useState<boolean>(initialProps.snowfallEnabled);
  const snowfallEnabledRef = useRef<boolean>(snowfallEnabled);
  snowfallEnabledRef.current = snowfallEnabled;
  const keyboardMetricsRef = useRef({
    heightDp: initialProps.keyboardHeightDp,
    visible: initialProps.keyboardVisible,
    measured: initialProps.keyboardHeightDp > 0,
  });
  const maxViewportHeightRef = useRef<number>(0);
  const lastViewportWidthRef = useRef<number>(0);
  const viewportThemeRef = useRef<ThemeMode>(viewportTheme);
  viewportThemeRef.current = viewportTheme;
  const viewportPresetRef = useRef<ThemePresetId>(viewportPreset);
  viewportPresetRef.current = viewportPreset;
  const isBubbleRef = useRef<boolean>(initialProps.isBubble);
  isBubbleRef.current = initialProps.isBubble;
  const themePreferenceRef = useRef<ThemePreference>(initialProps.themePreference);
  const systemThemeRef = useRef<ThemeMode>(initialProps.systemTheme);
  const activeLocaleRef = useRef<LocaleCode>(initialProps.locale);
  const mockBubbleStatusRef = useRef<NativeChatBubbleStatus>(bootConfig.initialBubbleStatus);
  const mockSystemEnabledRef = useRef<boolean>(initialProps.systemBubbleEnabled);
  const mockAndroidBubbleEnabledRef = useRef<boolean>(bootConfig.mockAndroidBubble !== 'none');
  const mockActiveBubbleIdsRef = useRef<string[]>([]);
  const imeInsetsRef = useRef({ imeBottom: 0, imeVisible: false });
  const lastViewportHeightRef = useRef<number>(0);
  const lynxReadyRef = useRef<boolean>(false);
  const callReadyRef = useRef<boolean>(false);
  const lastAppResumedEmitRef = useRef<number>(0);
  const pendingOpenConversationRef = useRef<string | null>(null);
  const pendingCloseChatThreadRef = useRef<boolean>(false);
  const pendingCloseChatThreadConvIdRef = useRef<string | null>(null);
  const pendingBubbleStatusRef = useRef<NativeChatBubbleStatus | null>(null);
  const pendingActiveBubblesRef = useRef<string[] | null>(null);
  const pendingCallActionRef = useRef<CallDeepLinkPayload | null>(null);
  const pendingForegroundStateRef = useRef<boolean | null>(null);
  const lynxCanGoBackRef = useRef<boolean>(false);
  const [callSession, setCallSession] = useState<CallJoinSessionPayload | null>(null);
  const [callMinimized, setCallMinimized] = useState<boolean>(false);
  const callSessionRef = useRef<CallJoinSessionPayload | null>(callSession);
  callSessionRef.current = callSession;
  const callMinimizedRef = useRef<boolean>(callMinimized);
  callMinimizedRef.current = callMinimized;
  const [mediaViewerState, setMediaViewerState] = useState<MediaViewerState | null>(null);
  const mediaViewerStateRef = useRef<MediaViewerState | null>(mediaViewerState);
  mediaViewerStateRef.current = mediaViewerState;

  const mockBubbleRefs = useMemo(
    () => ({
      enabledRef: mockAndroidBubbleEnabledRef,
      statusRef: mockBubbleStatusRef,
      systemEnabledRef: mockSystemEnabledRef,
      activeIdsRef: mockActiveBubbleIdsRef,
    }),
    [],
  );

  const bootQueues = useMemo(
    () => ({
      pendingOpenConversationRef,
      pendingCloseChatThreadRef,
      pendingCloseChatThreadConvIdRef,
      pendingBubbleStatusRef,
      pendingActiveBubblesRef,
      pendingForegroundStateRef,
    }),
    [],
  );

  const syncPreviewCanGoBack = useCallback(() => {
    const overlayBlocksBack =
      (Boolean(callSessionRef.current) && !callMinimizedRef.current) ||
      Boolean(mediaViewerStateRef.current);
    setCanGoBack(lynxCanGoBackRef.current || overlayBlocksBack);
  }, []);

  useEffect(() => {
    syncPreviewCanGoBack();
  }, [callSession, callMinimized, mediaViewerState, syncPreviewCanGoBack]);

  useLayoutEffect(() => {
    themePreferenceRef.current = initialProps.themePreference;
    systemThemeRef.current = initialProps.systemTheme;
    activeLocaleRef.current = initialProps.locale;
    mockBubbleStatusRef.current = { ...bootConfig.initialBubbleStatus };
    mockSystemEnabledRef.current = initialProps.systemBubbleEnabled;
    mockAndroidBubbleEnabledRef.current = bootConfig.mockAndroidBubble !== 'none';
    setViewportTheme(initialProps.theme);
    setViewportPreset(initialProps.themePreset);
    setSnowfallEnabled(initialProps.snowfallEnabled);
    applySnowfallDomState(initialProps.snowfallEnabled);
    if (initialProps.keyboardHeightDp > 0) {
      syncKeyboardCssAndGlobal(initialProps.keyboardHeightDp);
    }
  }, [
    bootConfig.initialBubbleStatus,
    bootConfig.mockAndroidBubble,
    initialProps.systemBubbleEnabled,
    initialProps.theme,
    initialProps.themePreference,
    initialProps.themePreset,
    initialProps.systemTheme,
    initialProps.locale,
    initialProps.snowfallEnabled,
    initialProps.keyboardHeightDp,
  ]);

  const applySnowfallUpdate = useCallback((raw: unknown) => {
    const nextEnabled = parseSnowfallEnabled(raw);
    fallbackStorageSet('snowfallEnabled', nextEnabled ? 'true' : 'false');
    snowfallEnabledRef.current = nextEnabled;
    setSnowfallEnabled(nextEnabled);
    applySnowfallDomState(nextEnabled);
    if (lynxViewRef.current) {
      lynxViewRef.current.globalProps = {
        ...(lynxViewRef.current.globalProps as Record<string, unknown> | undefined),
        snowfallEnabled: nextEnabled,
      };
    }
    window.dispatchEvent(
      new CustomEvent(SNOWFALL_EVENT_NAME, { detail: { enabled: nextEnabled } }),
    );
    return nextEnabled;
  }, []);

  const handleNativeModulesCall = useCallback(
    (name: string, data: Record<string, unknown> | undefined, moduleName: string) => {
      if (moduleName !== 'bridge') return undefined;

      switch (name) {
        case 'storage.set': {
          const key = typeof data?.key === 'string' ? data.key : '';
          const value = typeof data?.value === 'string' ? data.value : String(data?.value ?? '');
          if (key) {
            if (key === 'chatBubblePrefs' && !ALLOWED_STORAGE_KEYS.has('chatBubblePrefs')) {
              return { ok: false };
            }
            fallbackStorageSet(key, value);
            if (key === 'theme') {
              const pref = normalizeThemePreference(value);
              themePreferenceRef.current = pref;
              setViewportTheme(resolveTheme(pref, systemThemeRef.current));
            } else if (key === 'themePreset') {
              setViewportPreset(normalizeThemePreset(value));
            } else if (key === 'locale') {
              activeLocaleRef.current = normalizeLocale(value);
            } else if (key === 'snowfallEnabled') {
              applySnowfallUpdate(value);
            }
          }
          return { ok: true };
        }
        case 'snowfall.set':
          return { ok: true, enabled: applySnowfallUpdate(data?.enabled) };
        case 'keyboard.hide':
          return dispatchKeyboardHide(
            undefined,
            lynxViewRef.current,
            inputCaretControllerRef.current,
            data,
          );
        case 'input.setCaretMode':
          return dispatchInputSetCaretMode(undefined, inputCaretControllerRef.current, data);
        case 'input.syncCaret':
          return dispatchInputSyncCaret(inputCaretControllerRef.current, data);
        case 'keyboard.getMetrics': {
          const effectiveHeight =
            normalizeMeasuredKeyboardDp(window.__CNC_KEYBOARD_HEIGHT_DP__) ||
            keyboardMetricsRef.current.heightDp ||
            readStoredKeyboardHeightDp();
          return {
            heightDp: effectiveHeight,
            visible: keyboardMetricsRef.current.visible || imeInsetsRef.current.imeVisible,
            measured: effectiveHeight > 0,
            viewportHeight: maxViewportHeightRef.current || lastViewportHeightRef.current,
            viewportWidth: lastViewportWidthRef.current,
          };
        }
        case 'storage.remove': {
          const key = typeof data?.key === 'string' ? data.key : '';
          if (key) fallbackStorageRemove(key);
          return { ok: true };
        }
        case 'cache.get':
          return { value: postCacheGet(data?.key) };
        case 'cache.set':
          return { ok: postCacheSet(data?.key, data?.value) };
        case 'cache.remove':
          return { ok: postCacheRemove(data?.key) };
        case 'cache.clear':
          return { ok: postCacheClear(data?.prefix) };
        case 'auth.openSso': {
          const url = typeof data?.url === 'string' ? data.url.trim() : '';
          if (url.startsWith('https://') || url.startsWith('http://') || url.startsWith('/auth/')) {
            window.location.assign(url);
            return { launched: true };
          }
          return { launched: false };
        }
        case 'browser.openUrl': {
          const url = typeof data?.url === 'string' ? data.url.trim() : '';
          if (!url || !isSafeHttpsUrl(url)) return { opened: false };
          window.open(url, '_blank', 'noopener,noreferrer');
          return { opened: true };
        }
        case 'share.native':
          return dispatchShareNative(undefined, data);
        case 'clipboard.write':
          return dispatchClipboardWrite(undefined, data);
        case 'nav.canGoBack':
          lynxCanGoBackRef.current = Boolean(data?.canGoBack);
          syncPreviewCanGoBack();
          return { ok: true };
        case 'theme.set': {
          const rawPref = data?.themePreference;
          if (rawPref === 'system' || rawPref === 'light' || rawPref === 'dark') {
            themePreferenceRef.current = rawPref;
            fallbackStorageSet('theme', rawPref);
          }
          if (typeof data?.themePreset === 'string') {
            const nextPreset = normalizeThemePreset(data.themePreset);
            fallbackStorageSet('themePreset', nextPreset);
            setViewportPreset(nextPreset);
          }
          const nextTheme: ThemeMode =
            data?.theme === 'light' || data?.theme === 'dark'
              ? data.theme
              : resolveTheme(themePreferenceRef.current, systemThemeRef.current);
          setViewportTheme(nextTheme);
          return { ok: true };
        }
        case 'chat.getBubbleStatus':
          return { ...mockBubbleStatusRef.current };
        case 'chat.requestNotificationPermission':
          return mockRequestNotificationPermission(mockBubbleRefs);
        case 'chat.openBubbleSettings':
          return mockOpenBubbleSettings(mockBubbleRefs);
        case 'chat.setSystemBubbleEnabled':
          return mockSetSystemBubbleEnabled(mockBubbleRefs, Boolean(data?.enabled));
        case 'chat.getActiveBubbleIds':
          return { activeBubbleIds: [...mockActiveBubbleIdsRef.current] };
        case 'chat.syncBubbleMetadata': {
          const convId =
            typeof data?.conversationId === 'string' ? data.conversationId.trim() : '';
          return {
            ok:
              mockAndroidBubbleEnabledRef.current &&
              Boolean(convId) &&
              mockActiveBubbleIdsRef.current.includes(convId),
          };
        }
        case 'chat.showBubble':
          return mockShowBubble(mockBubbleRefs, data);
        case 'chat.dismissBubble':
          return mockDismissBubble(mockBubbleRefs, data);
        case 'chat.openInMainApp':
          return {
            opened:
              mockAndroidBubbleEnabledRef.current &&
              typeof data?.conversationId === 'string' &&
              data.conversationId.trim().length > 0,
          };
        case 'chat.closeBubble':
          return { closed: mockAndroidBubbleEnabledRef.current };
        case 'call.ready': {
          callReadyRef.current = true;
          if (pendingCallActionRef.current && lynxViewRef.current) {
            const queued = pendingCallActionRef.current;
            pendingCallActionRef.current = null;
            lynxViewRef.current.sendGlobalEvent('callDeepLink', [queued]);
          }
          return { ok: true };
        }
        case 'call.setIncomingAlert': {
          if (Boolean(data?.active)) lazyStartIncomingRingtone();
          else lazyStopCallTone();
          return { ok: true };
        }
        case 'call.joinSession': {
          const parsed = parseCallJoinSessionPayload(data);
          if (!parsed) return { ok: false };
          lazyStopCallTone();
          const enriched: CallJoinSessionPayload = {
            ...parsed,
            theme: parsed.theme ?? viewportThemeRef.current,
            themePreset: parsed.themePreset ?? viewportPresetRef.current,
          };
          callSessionRef.current = enriched;
          callMinimizedRef.current = false;
          setCallSession(enriched);
          setCallMinimized(false);
          syncPreviewCanGoBack();
          return { ok: true };
        }
        case 'call.endSession': {
          const targetId = typeof data?.callId === 'string' ? data.callId.trim() : '';
          lazyStopCallTone();
          if (!targetId || callSessionRef.current?.call.id === targetId) {
            callSessionRef.current = null;
            callMinimizedRef.current = false;
            setCallSession(null);
            setCallMinimized(false);
            syncPreviewCanGoBack();
          }
          return { ok: true };
        }
        case 'call.updateState': {
          const incomingCall =
            data?.call && typeof data.call === 'object' ? (data.call as ChatCallDto) : null;
          if (!incomingCall || typeof incomingCall.id !== 'string' || !incomingCall.id) {
            return { ok: false };
          }
          if (callSessionRef.current?.call.id === incomingCall.id) {
            if (isTerminalCallStatus(incomingCall.status)) {
              lazyStopCallTone();
              callSessionRef.current = null;
              callMinimizedRef.current = false;
              setCallSession(null);
              setCallMinimized(false);
              syncPreviewCanGoBack();
            } else {
              const updated: CallJoinSessionPayload = {
                ...callSessionRef.current,
                call: incomingCall,
              };
              callSessionRef.current = updated;
              setCallSession(updated);
            }
          }
          return { ok: true };
        }
        case 'call.openInMainApp': {
          const parsed = parseCallDeepLinkPayload(data);
          if (!parsed) return { opened: false };
          return { opened: mockAndroidBubbleEnabledRef.current || isBubbleRef.current };
        }
        case 'file.pickAndUpload':
          return lazyFilePickAndUpload(undefined, data);
        case 'file.download':
          return lazyFileDownload(undefined, data);
        case 'media.openViewer': {
          const parsed = parseMediaViewerRequest(data, activeLocaleRef.current);
          if (!parsed) return { ok: false, error: 'invalid_media' };
          mediaViewerStateRef.current = parsed;
          setMediaViewerState(parsed);
          syncPreviewCanGoBack();
          return { ok: true };
        }
        default:
          return undefined;
      }
    },
    [applySnowfallUpdate, mockBubbleRefs, syncPreviewCanGoBack],
  );

  useLayoutEffect(() => {
    const el = lynxViewRef.current;
    if (!el) return;

    el.globalProps = initialProps;
    el.onNativeModulesCall = handleNativeModulesCall;
    el.resolveResource = resolvePreviewResource;

    const inputCaretController = createInputCaretController({
      getRoot: () => lynxViewRef.current?.shadowRoot ?? document,
      getShadowHost: () => lynxViewRef.current,
      onSelectionChanged: (payload) => {
        lynxViewRef.current?.sendGlobalEvent('inputSelectionChanged', [payload]);
      },
      onUserRequestKeyboard: (payload) => {
        lynxViewRef.current?.sendGlobalEvent('composerInputRestoreKeyboard', [payload]);
      },
    });
    inputCaretControllerRef.current = inputCaretController;
    inputCaretController.attach();

    const dispatchSystemTheme = (resolvedSystemTheme: ThemeMode) => {
      const normalized = normalizeThemeMode(resolvedSystemTheme);
      systemThemeRef.current = normalized;
      if (themePreferenceRef.current === 'system') setViewportTheme(normalized);
      lynxViewRef.current?.sendGlobalEvent('systemThemeChanged', [{ theme: normalized }]);
    };

    window.__cncAndroidBack = () => {
      if (callSessionRef.current && !callMinimizedRef.current) {
        callMinimizedRef.current = true;
        setCallMinimized(true);
        syncPreviewCanGoBack();
        return;
      }
      if (mediaViewerStateRef.current) {
        mediaViewerStateRef.current = null;
        setMediaViewerState(null);
        syncPreviewCanGoBack();
        return;
      }
      lynxViewRef.current?.sendGlobalEvent('androidBack', []);
    };
    window.__cncCallPermissionsResult = (statusJson: string) => {
      deliverCallPermissionsResult(statusJson);
    };
    window.__cncCallAction = (payloadJson: string) => {
      const parsed = parseCallDeepLinkPayload(payloadJson);
      if (!parsed) return;
      if (callReadyRef.current && lynxViewRef.current) {
        lynxViewRef.current.sendGlobalEvent('callDeepLink', [parsed]);
      } else {
        pendingCallActionRef.current = parsed;
      }
    };
    window.__cncSsoSession = (token: string, userId: string) => {
      fallbackStorageSet('token', token);
      if (userId) fallbackStorageSet('userId', userId);
      lynxViewRef.current?.sendGlobalEvent('ssoSession', [{ token, userId }]);
    };
    window.__cncOpenConversation = (conversationId: string) => {
      const cleanId = typeof conversationId === 'string' ? conversationId.trim() : '';
      if (!cleanId) return;
      pendingCloseChatThreadRef.current = false;
      pendingCloseChatThreadConvIdRef.current = null;
      if (lynxReadyRef.current && lynxViewRef.current) {
        lynxViewRef.current.sendGlobalEvent('openConversation', [{ conversationId: cleanId }]);
      } else {
        pendingOpenConversationRef.current = cleanId;
      }
    };
    window.__cncCloseChatThread = (conversationId?: string) => {
      const cleanId = typeof conversationId === 'string' ? conversationId.trim() : '';
      if (!cleanId || pendingOpenConversationRef.current === cleanId) {
        pendingOpenConversationRef.current = null;
      }
      if (lynxReadyRef.current && lynxViewRef.current) {
        lynxViewRef.current.sendGlobalEvent(
          'closeChatThread',
          cleanId ? [{ conversationId: cleanId }] : [],
        );
      } else {
        pendingCloseChatThreadRef.current = true;
        pendingCloseChatThreadConvIdRef.current = cleanId || null;
      }
    };
    window.__cncActiveBubblesChanged = (idsJson: string) => {
      try {
        const parsed = JSON.parse(idsJson);
        if (!Array.isArray(parsed)) return;
        mockActiveBubbleIdsRef.current = parsed
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          .slice(-3);
        applyActiveBubblesGlobalUpdate(
          lynxViewRef.current,
          lynxReadyRef.current,
          mockActiveBubbleIdsRef.current,
          pendingActiveBubblesRef,
        );
      } catch {
        // Ignore invalid bubble id JSON.
      }
    };
    window.__cncBubbleStatusChanged = (statusJson: string) => {
      const parsedStatus = parseBubbleStatus(statusJson);
      mockBubbleStatusRef.current = parsedStatus;
      applyBubbleStatusGlobalUpdate(
        lynxViewRef.current,
        lynxReadyRef.current,
        parsedStatus,
        pendingBubbleStatusRef,
      );
    };
    window.__cncSystemThemeChanged = (nextSystemTheme: ThemeMode) => {
      dispatchSystemTheme(nextSystemTheme);
    };
    window.__cncSafeAreaInsets = (top: number, bottom: number) => {
      const safeAreaTop = typeof top === 'number' && Number.isFinite(top) && top >= 0 ? top : 0;
      const safeAreaBottom =
        typeof bottom === 'number' && Number.isFinite(bottom) && bottom >= 0 ? bottom : 0;
      if (lynxViewRef.current) {
        lynxViewRef.current.globalProps = {
          ...(lynxViewRef.current.globalProps as Record<string, unknown> | undefined),
          safeAreaTop,
          safeAreaBottom,
        };
        lynxViewRef.current.sendGlobalEvent('safeAreaInsetsChanged', [
          { safeAreaTop, safeAreaBottom },
        ]);
      }
    };

    const emitImeInsets = (
      imeBottomRaw: number,
      imeVisibleRaw: boolean,
      syncGlobalProps: boolean,
    ) => {
      const imeBottom =
        typeof imeBottomRaw === 'number' && Number.isFinite(imeBottomRaw) && imeBottomRaw >= 0
          ? imeBottomRaw
          : 0;
      const imeVisible = Boolean(imeVisibleRaw) || imeBottom > 0;
      const viewportHeight = measureHostViewportHeight(el);
      const previousViewportHeight = lastViewportHeightRef.current;
      if (viewportHeight > 0) lastViewportHeightRef.current = viewportHeight;
      const shrunk =
        previousViewportHeight > 0 &&
        viewportHeight > 0 &&
        viewportHeight < previousViewportHeight - 1;
      const imeChanged =
        imeInsetsRef.current.imeBottom !== imeBottom ||
        imeInsetsRef.current.imeVisible !== imeVisible;
      imeInsetsRef.current = { imeBottom, imeVisible };
      if (lynxViewRef.current) {
        if (syncGlobalProps || imeChanged) {
          lynxViewRef.current.globalProps = {
            ...(lynxViewRef.current.globalProps as Record<string, unknown> | undefined),
            imeBottom,
            imeVisible,
          };
        }
        lynxViewRef.current.sendGlobalEvent('imeInsetsChanged', [
          { imeBottom, imeVisible, viewportHeight, previousViewportHeight, shrunk },
        ]);
      }
    };

    window.__cncImeInsets = (imeBottomDp: number, imeVisible: boolean) => {
      emitImeInsets(imeBottomDp, imeVisible, true);
    };

    const viewportCtrl = createHostKeyboardAndViewportController({
      el,
      lynxViewRef,
      keyboardMetricsRef,
      imeInsetsRef,
      maxViewportHeightRef,
      lastViewportHeightRef,
      lastViewportWidthRef,
      preferElementWidth: true,
      isEditableFocused: isEditableElementFocused,
      emitImeInsets,
    });
    window.addEventListener(KEYBOARD_METRICS_EVENT_NAME, viewportCtrl.handleNativeKeyboardMetrics);
    const visualViewport = window.visualViewport;
    visualViewport?.addEventListener?.('resize', viewportCtrl.handleHostViewportResize);
    window.addEventListener('resize', viewportCtrl.handleHostViewportResize);

    let hostResizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      try {
        hostResizeObserver = new ResizeObserver(() => viewportCtrl.handleHostViewportResize());
        hostResizeObserver.observe(el);
      } catch {
        hostResizeObserver = null;
      }
    }

    const detachSnowAndMedia = attachSnowfallAndMediaListeners({
      lynxViewRef,
      snowfallEnabledRef,
      setSnowfallEnabled,
      syncGlobalPropsOnStorage: false,
      onSystemThemeChange: dispatchSystemTheme,
      onA11yChange: () => {
        const nextFlags = detectA11yFlags();
        if (lynxViewRef.current) {
          lynxViewRef.current.globalProps = {
            ...(lynxViewRef.current.globalProps as Record<string, unknown> | undefined),
            ...nextFlags,
          };
          lynxViewRef.current.sendGlobalEvent('a11yChanged', [nextFlags]);
        }
      },
    });

    const emitAppResumed = () => {
      const now = Date.now();
      if (now - lastAppResumedEmitRef.current < 1000) return;
      lastAppResumedEmitRef.current = now;
      if (lynxReadyRef.current && lynxViewRef.current) {
        lynxViewRef.current.sendGlobalEvent('appResumed', [{ ts: now }]);
      }
    };
    const emitAppForegroundChanged = (isForeground: boolean) => {
      const flag = Boolean(isForeground);
      if (lynxReadyRef.current && lynxViewRef.current) {
        lynxViewRef.current.sendGlobalEvent('appForegroundChanged', [{ isForeground: flag }]);
      } else {
        pendingForegroundStateRef.current = flag;
      }
    };
    window.__cncAppResumed = emitAppResumed;
    window.__cncAppForegroundChanged = emitAppForegroundChanged;
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        emitAppResumed();
        emitAppForegroundChanged(true);
      } else {
        emitAppForegroundChanged(false);
      }
    };
    const handlePageHide = () => emitAppForegroundChanged(false);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', emitAppResumed);
    window.addEventListener('online', emitAppResumed);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      inputCaretController.detach();
      if (inputCaretControllerRef.current === inputCaretController) {
        inputCaretControllerRef.current = null;
      }
      lazyStopCallTone();
      delete window.__cncAndroidBack;
      delete window.__cncCallPermissionsResult;
      delete window.__cncCallAction;
      delete window.__cncAppResumed;
      delete window.__cncAppForegroundChanged;
      delete window.__cncSsoSession;
      delete window.__cncOpenConversation;
      delete window.__cncCloseChatThread;
      delete window.__cncBubbleStatusChanged;
      delete window.__cncActiveBubblesChanged;
      delete window.__cncSystemThemeChanged;
      delete window.__cncSafeAreaInsets;
      delete window.__cncImeInsets;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', emitAppResumed);
      window.removeEventListener('online', emitAppResumed);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener(
        KEYBOARD_METRICS_EVENT_NAME,
        viewportCtrl.handleNativeKeyboardMetrics,
      );
      visualViewport?.removeEventListener?.('resize', viewportCtrl.handleHostViewportResize);
      window.removeEventListener('resize', viewportCtrl.handleHostViewportResize);
      hostResizeObserver?.disconnect();
      detachSnowAndMedia();
    };
  }, [initialProps, handleNativeModulesCall, reloadKey, syncPreviewCanGoBack]);

  usePreviewBoot({
    reloadKey,
    lynxViewRef,
    lynxReadyRef,
    callReadyRef,
    keyboardMetricsRef,
    maxViewportHeightRef,
    lastViewportHeightRef,
    lastViewportWidthRef,
    queues: bootQueues,
    setStatus,
    setStatusDetail,
  });

  const handleCallSessionState = useCallback((state: CallSessionStatePayload) => {
    lynxViewRef.current?.sendGlobalEvent('callSessionState', [state]);
  }, []);
  const handleCallActionRequested = useCallback((action: CallActionRequestedPayload) => {
    lynxViewRef.current?.sendGlobalEvent('callActionRequested', [action]);
  }, []);
  const handleCloseCallOverlay = useCallback(() => {
    callSessionRef.current = null;
    callMinimizedRef.current = false;
    setCallSession(null);
    setCallMinimized(false);
    syncPreviewCanGoBack();
  }, [syncPreviewCanGoBack]);
  const handleCloseMediaViewer = useCallback(() => {
    mediaViewerStateRef.current = null;
    setMediaViewerState(null);
    syncPreviewCanGoBack();
  }, [syncPreviewCanGoBack]);
  const handleDownloadMediaItem = useCallback(async (item: MediaViewerItem) => {
    return lazyDownloadMediaItem(undefined, item);
  }, []);

  return (
    <div className={`preview-root preview-root--${viewportTheme}`}>
      <PreviewHeader
        status={status}
        statusDetail={statusDetail}
        canGoBack={canGoBack}
        mode={mode}
        onSimulateBack={() => window.__cncAndroidBack?.()}
        onReload={() => setReloadKey((k) => k + 1)}
        onToggleMode={() => setMode((prev) => (prev === 'mobile' ? 'fullscreen' : 'mobile'))}
      />

      <main className={`preview-stage preview-stage--${mode}`}>
        <div className={mode === 'mobile' ? 'phone-bezel' : 'fullscreen-frame'}>
          {mode === 'mobile' && (
            <div className="phone-notch-bar" aria-hidden="true">
              <div className="phone-notch-pill" />
            </div>
          )}

          <div
            className="lynx-viewport"
            style={{
              position: 'relative',
              backgroundColor:
                viewportTheme === 'light'
                  ? PRESET_CANVAS[viewportPreset].light
                  : PRESET_CANVAS[viewportPreset].dark,
            }}
          >
            <lynx-view
              key={reloadKey}
              ref={lynxViewRef}
              url={BUNDLE_PATH}
              global-props={initialPropsJson}
              transform-vh=""
              transform-vw=""
              style={{ width: '100%', minWidth: '100%', height: '100%', display: 'flex' }}
            />

            {snowfallEnabled && isWinterSnowSeason() && (
              <Suspense fallback={null}>
                <WinterSnowfallOverlay
                  enabled={snowfallEnabled}
                  theme={viewportTheme}
                  containerMode="contained"
                />
              </Suspense>
            )}

            {mediaViewerState && (
              <Suspense fallback={null}>
                <MediaViewerOverlay
                  state={mediaViewerState}
                  onClose={handleCloseMediaViewer}
                  onDownload={handleDownloadMediaItem}
                  containerMode="contained"
                />
              </Suspense>
            )}

            {callSession && (
              <Suspense fallback={null}>
                <LiveKitCallOverlay
                  session={callSession}
                  minimized={callMinimized}
                  onMinimizedChange={setCallMinimized}
                  onSessionState={handleCallSessionState}
                  onActionRequested={handleCallActionRequested}
                  onCloseOverlay={handleCloseCallOverlay}
                  containerMode="contained"
                />
              </Suspense>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;
