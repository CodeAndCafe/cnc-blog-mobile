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
  parseCallDeepLinkPayload,
  type CallActionRequestedPayload,
  type CallDeepLinkPayload,
  type CallJoinSessionPayload,
  type CallSessionStatePayload,
} from './call/callBridgeTypes';
import {
  createInputCaretController,
  type InputCaretController,
} from './input/inputCaretBridge';
import {
  parseMediaViewerRequest,
  type MediaViewerItem,
  type MediaViewerState,
} from './media/mediaBridgeTypes';
import {
  getAndroidBridge,
  parseBubbleStatus,
  readInitialGlobalProps,
  resolveMobileResource,
} from './shell/bootProps';
import {
  buildShowChatBubblePayload,
  buildSyncBubbleMetadataPayload,
  dispatchClipboardWrite,
  dispatchInputSetCaretMode,
  dispatchInputSyncCaret,
  dispatchKeyboardHide,
  dispatchShareNative,
  lazyDeliverFileUploadResult,
  lazyDownloadMediaItem,
  lazyFileDownload,
  lazyFilePickAndUpload,
  lazyStartIncomingRingtone,
  lazyStopCallTone,
  readBubbleStatusAfterSystemToggle,
} from './shell/bridgeHelpers';
import {
  attachSnowfallAndMediaListeners,
  createHostKeyboardAndViewportController,
  useWinterSeasonSync,
} from './shell/hostRuntimeHooks';
import {
  isEditableElementFocused,
  normalizeMeasuredKeyboardDp,
  readEffectiveKeyboardMetrics,
  syncKeyboardCssAndGlobal,
} from './shell/keyboardMetrics';
import {
  applyCallEndSessionAction,
  applyCallJoinSessionAction,
  applyCallUpdateStateAction,
  applyThemeBridgeAction,
  clearNativeShellWindowCallbacks,
  computeImeInsetsPayload,
  registerSecondaryNativeCallbacks,
  syncAppReadySafeArea,
} from './shell/nativeBridgeActions';
import { ShellSplashAndErrorOverlays } from './shell/ShellOverlays';
import {
  ALLOWED_STORAGE_KEYS,
  BUNDLE_URL,
  DEFAULT_BUBBLE_STATUS,
  SNOWFALL_EVENT_NAME,
  type LocaleCode,
  type NativeChatBubbleStatus,
  type ShellState,
  type ThemeMode,
  type ThemePreference,
  type ThemePresetId,
} from './shell/shellTypes';
import {
  fallbackStorageRemove,
  fallbackStorageSet,
  postCacheClear,
  postCacheGet,
  postCacheRemove,
  postCacheSet,
} from './shell/storageAndCache';
import {
  applyDocumentTheme,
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
} from './shell/themeSurface';
import { useAndroidBootLifecycle } from './shell/useAndroidBootLifecycle';
import { isWinterSnowSeason } from './winter/winterSeason';

const LiveKitCallOverlay = lazy(() => import('./call/LiveKitCallOverlay'));
const MediaViewerOverlay = lazy(() => import('./media/MediaViewerOverlay'));
const WinterSnowfallOverlay = lazy(() => import('./winter/WinterSnowfallOverlay'));

const KEYBOARD_METRICS_EVENT_NAME = 'cnc-keyboard-metrics';

export function App() {
  const [reloadKey, setReloadKey] = useState<number>(0);
  const [shellState, setShellState] = useState<ShellState>('loading');
  const [overlayMounted, setOverlayMounted] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [inWinterSeason, setInWinterSeason] = useState<boolean>(() => isWinterSnowSeason());
  const lynxViewRef = useRef<LynxViewElement | null>(null);
  const inputCaretControllerRef = useRef<InputCaretController | null>(null);
  const btsReadyRef = useRef<boolean>(false);
  const checkReadyRef = useRef<(() => void) | null>(null);
  const onSafeAreaUpdatedDuringBootRef = useRef<(() => void) | null>(null);
  const nativeReadyNotifiedRef = useRef<boolean>(false);

  const initialProps = useMemo(() => readInitialGlobalProps(), [reloadKey]);
  const initialPropsJson = useMemo(() => JSON.stringify(initialProps), [initialProps]);
  void initialProps.initialPostListCache;

  const [activeTheme, setActiveTheme] = useState<ThemeMode>(initialProps.theme);
  const [activePreset, setActivePreset] = useState<ThemePresetId>(initialProps.themePreset);
  const activeThemeRef = useRef<ThemeMode>(activeTheme);
  activeThemeRef.current = activeTheme;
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
  const themePreferenceRef = useRef<ThemePreference>(initialProps.themePreference);
  const themePresetRef = useRef<ThemePresetId>(initialProps.themePreset);
  const systemThemeRef = useRef<ThemeMode>(initialProps.systemTheme);
  const activeLocaleRef = useRef<LocaleCode>(initialProps.locale);
  const safeAreaRef = useRef({
    safeAreaTop: initialProps.safeAreaTop,
    safeAreaBottom: initialProps.safeAreaBottom,
  });
  const [safeAreaInsets, setSafeAreaInsets] = useState({
    safeAreaTop: initialProps.safeAreaTop,
    safeAreaBottom: initialProps.safeAreaBottom,
  });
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

  const syncAndroidCanGoBack = useCallback(() => {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.setCanGoBack === 'function') {
      const overlayBlocksBack =
        (Boolean(callSessionRef.current) && !callMinimizedRef.current) ||
        Boolean(mediaViewerStateRef.current);
      bridge.setCanGoBack(lynxCanGoBackRef.current || overlayBlocksBack);
    }
  }, []);

  useEffect(() => {
    syncAndroidCanGoBack();
  }, [callSession, callMinimized, mediaViewerState, syncAndroidCanGoBack]);

  useWinterSeasonSync(snowfallEnabledRef, setInWinterSeason);

  useLayoutEffect(() => {
    themePreferenceRef.current = initialProps.themePreference;
    themePresetRef.current = initialProps.themePreset;
    systemThemeRef.current = initialProps.systemTheme;
    activeLocaleRef.current = initialProps.locale;
    safeAreaRef.current = {
      safeAreaTop: initialProps.safeAreaTop,
      safeAreaBottom: initialProps.safeAreaBottom,
    };
    setSafeAreaInsets({
      safeAreaTop: initialProps.safeAreaTop,
      safeAreaBottom: initialProps.safeAreaBottom,
    });
    setActiveTheme(initialProps.theme);
    setActivePreset(initialProps.themePreset);
    setSnowfallEnabled(initialProps.snowfallEnabled);
    applySnowfallDomState(initialProps.snowfallEnabled);
    if (initialProps.keyboardHeightDp > 0) {
      syncKeyboardCssAndGlobal(initialProps.keyboardHeightDp);
    }
    applyDocumentTheme(initialProps.theme, initialProps.themePreset);
  }, [
    initialProps.theme,
    initialProps.themePreference,
    initialProps.themePreset,
    initialProps.systemTheme,
    initialProps.locale,
    initialProps.safeAreaTop,
    initialProps.safeAreaBottom,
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
      const bridge = getAndroidBridge();

      switch (name) {
        case 'storage.set': {
          const key = typeof data?.key === 'string' ? data.key : '';
          const value = typeof data?.value === 'string' ? data.value : String(data?.value ?? '');
          if (!key) return { ok: false };
          if (key === 'theme') {
            const pref = normalizeThemePreference(value);
            themePreferenceRef.current = pref;
            const resolved = resolveTheme(pref, systemThemeRef.current);
            setActiveTheme(resolved);
            applyDocumentTheme(resolved, themePresetRef.current);
          } else if (key === 'themePreset') {
            const preset = normalizeThemePreset(value);
            themePresetRef.current = preset;
            setActivePreset(preset);
            applyDocumentTheme(resolveTheme(themePreferenceRef.current, systemThemeRef.current), preset);
          } else if (key === 'locale') {
            activeLocaleRef.current = normalizeLocale(value);
          } else if (key === 'snowfallEnabled') {
            applySnowfallUpdate(value);
            return { ok: true };
          } else if (key === 'chatBubblePrefs' && !ALLOWED_STORAGE_KEYS.has('chatBubblePrefs')) {
            return { ok: false };
          }
          if (bridge && typeof bridge.setStorage === 'function') bridge.setStorage(key, value);
          else fallbackStorageSet(key, value);
          return { ok: true };
        }
        case 'snowfall.set':
          return { ok: true, enabled: applySnowfallUpdate(data?.enabled) };
        case 'keyboard.hide': {
          void bridge?.hideKeyboard;
          return dispatchKeyboardHide(
            bridge,
            lynxViewRef.current,
            inputCaretControllerRef.current,
            data,
          );
        }
        case 'input.setCaretMode':
          return dispatchInputSetCaretMode(bridge, inputCaretControllerRef.current, data);
        case 'input.syncCaret':
          return dispatchInputSyncCaret(inputCaretControllerRef.current, data);
        case 'keyboard.getMetrics': {
          const live = readEffectiveKeyboardMetrics(bridge);
          const bridgeDp =
            bridge && typeof bridge.getKeyboardHeightDp === 'function'
              ? normalizeMeasuredKeyboardDp(bridge.getKeyboardHeightDp())
              : 0;
          const effectiveHeight = bridgeDp || live.heightDp || keyboardMetricsRef.current.heightDp;
          return {
            heightDp: effectiveHeight,
            visible: live.visible || imeInsetsRef.current.imeVisible,
            measured: effectiveHeight > 0,
            viewportHeight:
              maxViewportHeightRef.current ||
              lastViewportHeightRef.current ||
              (typeof window.innerHeight === 'number' ? Math.round(window.innerHeight) : 0),
            viewportWidth:
              lastViewportWidthRef.current ||
              (typeof window.innerWidth === 'number' ? Math.round(window.innerWidth) : 0),
          };
        }
        case 'storage.remove': {
          const key = typeof data?.key === 'string' ? data.key : '';
          if (!key) return { ok: false };
          if (bridge && typeof bridge.removeStorage === 'function') bridge.removeStorage(key);
          else fallbackStorageRemove(key);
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
          if (!url) return { launched: false };
          if (bridge && typeof bridge.openRauthySso === 'function') {
            bridge.openRauthySso(url);
            return { launched: true };
          }
          if (url.startsWith('https://') || url.startsWith('http://')) {
            window.location.assign(url);
            return { launched: true };
          }
          return { launched: false };
        }
        case 'browser.openUrl': {
          const url = typeof data?.url === 'string' ? data.url.trim() : '';
          if (!url || !isSafeHttpsUrl(url)) return { opened: false };
          if (bridge && typeof bridge.openExternalUrl === 'function') {
            return { opened: Boolean(bridge.openExternalUrl(url)) };
          }
          window.open(url, '_blank', 'noopener,noreferrer');
          return { opened: true };
        }
        case 'share.native':
          return dispatchShareNative(bridge, data);
        case 'clipboard.write':
          return dispatchClipboardWrite(bridge, data);
        case 'nav.canGoBack':
          lynxCanGoBackRef.current = Boolean(data?.canGoBack);
          syncAndroidCanGoBack();
          return { ok: true };
        case 'theme.set':
          return applyThemeBridgeAction({
            bridge,
            data,
            themePreferenceRef,
            themePresetRef,
            systemThemeRef,
            setActivePreset,
            setActiveTheme,
          });
        case 'chat.getBubbleStatus': {
          if (bridge && typeof bridge.getBubbleStatus === 'function') {
            try {
              return parseBubbleStatus(bridge.getBubbleStatus());
            } catch {
              return { ...DEFAULT_BUBBLE_STATUS };
            }
          }
          return { ...DEFAULT_BUBBLE_STATUS };
        }
        case 'chat.getActiveBubbleIds': {
          if (bridge && typeof bridge.getActiveBubbleIds === 'function') {
            try {
              const parsed = JSON.parse(bridge.getActiveBubbleIds());
              if (Array.isArray(parsed)) {
                return {
                  activeBubbleIds: parsed.filter(
                    (id): id is string => typeof id === 'string' && id.trim().length > 0,
                  ),
                };
              }
            } catch {
              return { activeBubbleIds: [] };
            }
          }
          return { activeBubbleIds: [] };
        }
        case 'chat.syncBubbleMetadata': {
          const payloadJson = buildSyncBubbleMetadataPayload(data);
          if (!payloadJson || !bridge || typeof bridge.syncBubbleMetadata !== 'function') {
            return { ok: false };
          }
          try {
            return { ok: Boolean(bridge.syncBubbleMetadata(payloadJson)) };
          } catch {
            return { ok: false };
          }
        }
        case 'chat.requestNotificationPermission':
          return { requested: Boolean(bridge?.requestNotificationPermission?.()) };
        case 'chat.openBubbleSettings':
          return { opened: Boolean(bridge?.openBubbleSettings?.()) };
        case 'chat.setSystemBubbleEnabled': {
          const enabled = Boolean(data?.enabled);
          if (lynxViewRef.current) {
            lynxViewRef.current.globalProps = {
              ...(lynxViewRef.current.globalProps as Record<string, unknown> | undefined),
              systemBubbleEnabled: enabled,
            };
          }
          if (bridge && typeof bridge.setSystemBubbleEnabled === 'function') {
            return readBubbleStatusAfterSystemToggle(
              bridge,
              Boolean(bridge.setSystemBubbleEnabled(enabled)),
              enabled,
            );
          }
          return { enabled: false };
        }
        case 'chat.showBubble': {
          const payloadJson = buildShowChatBubblePayload(data);
          if (!payloadJson || !bridge || typeof bridge.showChatBubble !== 'function') {
            return { shown: false };
          }
          try {
            return { shown: Boolean(bridge.showChatBubble(payloadJson)) };
          } catch {
            return { shown: false };
          }
        }
        case 'chat.dismissBubble': {
          const conversationId =
            typeof data?.conversationId === 'string' ? data.conversationId.trim() : '';
          return {
            dismissed: Boolean(conversationId && bridge?.dismissChatBubble?.(conversationId)),
          };
        }
        case 'chat.openInMainApp': {
          const conversationId =
            typeof data?.conversationId === 'string' ? data.conversationId.trim() : '';
          return {
            opened: Boolean(conversationId && bridge?.openConversationInMainApp?.(conversationId)),
          };
        }
        case 'chat.closeBubble':
          return { closed: Boolean(bridge?.closeBubble?.()) };
        case 'app.ready': {
          btsReadyRef.current = true;
          const needsEmit = syncAppReadySafeArea({
            lynxView: lynxViewRef.current,
            data,
            safeAreaRef,
            setSafeAreaInsets,
          });
          if (needsEmit) {
            lynxViewRef.current?.sendGlobalEvent('safeAreaInsetsChanged', [safeAreaRef.current]);
          }
          checkReadyRef.current?.();
          return { ok: true };
        }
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
          const active = Boolean(data?.active);
          if (bridge && typeof bridge.setIncomingCallAlert === 'function') {
            lazyStopCallTone();
            try {
              return { ok: Boolean(bridge.setIncomingCallAlert(active)) };
            } catch {
              return { ok: false };
            }
          }
          if (active) lazyStartIncomingRingtone();
          else lazyStopCallTone();
          return { ok: true };
        }
        case 'call.joinSession':
          return applyCallJoinSessionAction({
            bridge,
            data,
            activeThemeRef,
            themePresetRef,
            callSessionRef,
            callMinimizedRef,
            setCallSession,
            setCallMinimized,
            syncCanGoBack: syncAndroidCanGoBack,
          });
        case 'call.endSession':
          return applyCallEndSessionAction({
            bridge,
            data,
            callSessionRef,
            callMinimizedRef,
            setCallSession,
            setCallMinimized,
            syncCanGoBack: syncAndroidCanGoBack,
          });
        case 'call.updateState':
          return applyCallUpdateStateAction({
            bridge,
            data,
            callSessionRef,
            callMinimizedRef,
            setCallSession,
            setCallMinimized,
            syncCanGoBack: syncAndroidCanGoBack,
          });
        case 'call.openInMainApp': {
          const parsed = parseCallDeepLinkPayload(data);
          if (!parsed || !bridge || typeof bridge.openCallInMainApp !== 'function') {
            return { opened: false };
          }
          return { opened: Boolean(bridge.openCallInMainApp(JSON.stringify(parsed))) };
        }
        case 'file.pickAndUpload':
          return lazyFilePickAndUpload(bridge, data);
        case 'file.download':
          return lazyFileDownload(bridge, data);
        case 'media.openViewer': {
          const parsed = parseMediaViewerRequest(data, activeLocaleRef.current);
          if (!parsed) return { ok: false, error: 'invalid_media' };
          mediaViewerStateRef.current = parsed;
          setMediaViewerState(parsed);
          syncAndroidCanGoBack();
          return { ok: true };
        }
        default:
          return undefined;
      }
    },
    [applySnowfallUpdate, syncAndroidCanGoBack],
  );

  useLayoutEffect(() => {
    const el = lynxViewRef.current;
    if (!el) return;

    el.globalProps = initialProps;
    el.onNativeModulesCall = handleNativeModulesCall;
    el.resolveResource = (src: string) => resolveMobileResource(src, initialProps.apiBaseUrl);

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
      if (themePreferenceRef.current === 'system') {
        setActiveTheme(normalized);
        applyDocumentTheme(normalized, themePresetRef.current);
      }
      lynxViewRef.current?.sendGlobalEvent('systemThemeChanged', [{ theme: normalized }]);
    };

    window.__cncAndroidBack = () => {
      if (callSessionRef.current && !callMinimizedRef.current) {
        callMinimizedRef.current = true;
        setCallMinimized(true);
        syncAndroidCanGoBack();
        return;
      }
      if (mediaViewerStateRef.current) {
        mediaViewerStateRef.current = null;
        setMediaViewerState(null);
        syncAndroidCanGoBack();
        return;
      }
      lynxViewRef.current?.sendGlobalEvent('androidBack', []);
    };
    window.__cncCallPermissionsResult = (statusJson: string) => {
      deliverCallPermissionsResult(statusJson);
    };
    window.__cncFileUploadResult = (payloadJson: string) => {
      lazyDeliverFileUploadResult(payloadJson);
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
    window.__cncSafeAreaInsets = (top: number, bottom: number) => {
      const safeAreaTop = typeof top === 'number' && Number.isFinite(top) && top >= 0 ? top : 0;
      const safeAreaBottom =
        typeof bottom === 'number' && Number.isFinite(bottom) && bottom >= 0 ? bottom : 0;
      const changed =
        safeAreaRef.current.safeAreaTop !== safeAreaTop ||
        safeAreaRef.current.safeAreaBottom !== safeAreaBottom;
      safeAreaRef.current = { safeAreaTop, safeAreaBottom };
      setSafeAreaInsets({ safeAreaTop, safeAreaBottom });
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
      if (changed) onSafeAreaUpdatedDuringBootRef.current?.();
    };

    const emitImeInsets = (
      imeBottomRaw: number,
      imeVisibleRaw: boolean,
      syncGlobalProps: boolean,
    ) => {
      const payload = computeImeInsetsPayload({
        el,
        lynxView: lynxViewRef.current,
        imeBottomRaw,
        imeVisibleRaw,
        syncGlobalProps,
        imeInsetsRef,
        lastViewportHeightRef,
      });
      lynxViewRef.current?.sendGlobalEvent('imeInsetsChanged', [payload]);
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
      preferElementWidth: false,
      getBridge: getAndroidBridge,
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
      syncGlobalPropsOnStorage: true,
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
    const detachSecondaryCallbacks = registerSecondaryNativeCallbacks({
      lynxViewRef,
      lynxReadyRef,
      pendingOpenConversationRef,
      pendingCloseChatThreadRef,
      pendingCloseChatThreadConvIdRef,
      pendingBubbleStatusRef,
      pendingActiveBubblesRef,
      pendingForegroundStateRef,
      getBridge: getAndroidBridge,
      dispatchSystemTheme,
      emitAppResumed,
    });
    window.__cncAppResumed = () => {
      const bridge = getAndroidBridge();
      try {
        if (bridge?.getBubbleStatus) window.__cncBubbleStatusChanged?.(bridge.getBubbleStatus());
        if (bridge?.getActiveBubbleIds) {
          window.__cncActiveBubblesChanged?.(bridge.getActiveBubbleIds());
        }
      } catch {
        // Ignore transient bridge errors.
      }
      emitAppResumed();
    };

    return () => {
      inputCaretController.detach();
      if (inputCaretControllerRef.current === inputCaretController) {
        inputCaretControllerRef.current = null;
      }
      lazyStopCallTone();
      try {
        getAndroidBridge()?.setIncomingCallAlert?.(false);
      } catch {
        // Ignore teardown alert cleanup errors.
      }
      clearNativeShellWindowCallbacks();
      detachSecondaryCallbacks();
      window.removeEventListener(
        KEYBOARD_METRICS_EVENT_NAME,
        viewportCtrl.handleNativeKeyboardMetrics,
      );
      visualViewport?.removeEventListener?.('resize', viewportCtrl.handleHostViewportResize);
      window.removeEventListener('resize', viewportCtrl.handleHostViewportResize);
      hostResizeObserver?.disconnect();
      detachSnowAndMedia();
    };
  }, [initialProps, handleNativeModulesCall, reloadKey, syncAndroidCanGoBack]);

  const hasShadowCompiledStyles = useCallback((sr: ShadowRoot): boolean => {
    const hasCompiledStyles =
      (Array.isArray(sr.adoptedStyleSheets) && sr.adoptedStyleSheets.length > 0) ||
      Array.from(sr.querySelectorAll('style')).some(
        (styleEl) => (styleEl.textContent?.length ?? 0) > 100,
      );
    return hasCompiledStyles;
  }, []);

  const notifyNativeHostReady = useCallback(() => {
    if (nativeReadyNotifiedRef.current) return;
    nativeReadyNotifiedRef.current = true;
    try {
      getAndroidBridge()?.notifyWebReady?.();
    } catch {
      // Ignore bridge notification errors.
    }
  }, []);

  useAndroidBootLifecycle({
    reloadKey,
    nativeSplash: Boolean(initialProps.nativeSplash),
    lynxViewRef,
    lynxReadyRef,
    btsReadyRef,
    callReadyRef,
    checkReadyRef,
    onSafeAreaUpdatedDuringBootRef,
    safeAreaRef,
    keyboardMetricsRef,
    imeInsetsRef,
    maxViewportHeightRef,
    lastViewportHeightRef,
    lastViewportWidthRef,
    queues: bootQueues,
    setSafeAreaInsets,
    setShellState,
    setOverlayMounted,
    setErrorMessage,
    hasShadowCompiledStyles,
    notifyNativeHostReady,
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
    syncAndroidCanGoBack();
  }, [syncAndroidCanGoBack]);
  const handleCloseMediaViewer = useCallback(() => {
    mediaViewerStateRef.current = null;
    setMediaViewerState(null);
    syncAndroidCanGoBack();
  }, [syncAndroidCanGoBack]);
  const handleDownloadMediaItem = useCallback(async (item: MediaViewerItem) => {
    return lazyDownloadMediaItem(getAndroidBridge(), item);
  }, []);

  const activeCanvas = PRESET_CANVAS[activePreset] ?? PRESET_CANVAS['apple-glass'];
  const activeSurfaceStyle = {
    backgroundColor: activeTheme === 'light' ? activeCanvas.light : activeCanvas.dark,
    color: activeTheme === 'light' ? activeCanvas.fgLight : activeCanvas.fgDark,
  };
  const shouldMountSnowfall = snowfallEnabled && shellState === 'ready' && inWinterSeason;

  return (
    <div
      className={
        activeTheme === 'light' ? 'shell-root shell-root--light' : 'shell-root shell-root--dark'
      }
      style={activeSurfaceStyle}
    >
      <lynx-view
        key={reloadKey}
        ref={lynxViewRef}
        url={BUNDLE_URL}
        global-props={initialPropsJson}
        transform-vw=""
        transform-vh=""
        style={{ width: '100%', minWidth: '100%', height: '100%', display: 'flex' }}
      />

      {shouldMountSnowfall && (
        <Suspense fallback={null}>
          <WinterSnowfallOverlay
            enabled={snowfallEnabled && shellState === 'ready'}
            theme={activeTheme}
            containerMode="viewport"
          />
        </Suspense>
      )}

      <ShellSplashAndErrorOverlays
        shellState={shellState}
        overlayMounted={overlayMounted}
        activeTheme={activeTheme}
        activeSurfaceStyle={activeSurfaceStyle}
        errorMessage={errorMessage}
        onReload={() => setReloadKey((prev) => prev + 1)}
      />

      {mediaViewerState && (
        <Suspense fallback={null}>
          <MediaViewerOverlay
            state={mediaViewerState}
            onClose={handleCloseMediaViewer}
            onDownload={handleDownloadMediaItem}
            containerMode="viewport"
            safeAreaTop={safeAreaInsets.safeAreaTop}
            safeAreaBottom={safeAreaInsets.safeAreaBottom}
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
            getAndroidBridge={getAndroidBridge}
            containerMode="viewport"
            safeAreaTop={safeAreaInsets.safeAreaTop}
            safeAreaBottom={safeAreaInsets.safeAreaBottom}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
