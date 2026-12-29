import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import {
  deliverCallPermissionsResult,
  parseCallDeepLinkPayload,
  type CallActionRequestedPayload,
  type CallDeepLinkPayload,
  type CallJoinSessionPayload,
  type CallSessionStatePayload,
} from '../call/callBridgeTypes';
import {
  createInputCaretController,
  type InputCaretController,
} from '../input/inputCaretBridge';
import type { MediaViewerItem, MediaViewerState } from '../media/mediaBridgeTypes';
import type {
  MonopolyLaunchConfig,
  MonopolyScoreReport,
} from '../components/monopoly/monopolyTypes';
import {
  dispatchClipboardWrite,
  dispatchInputDeleteBackwardGrapheme,
  dispatchInputSetCaretMode,
  dispatchInputSyncCaret,
  dispatchKeyboardHide,
  dispatchShareNative,
  lazyCancelUpload,
  lazyDeliverFileUploadResult,
  lazyDeliverStagedMediaResult,
  lazyDeliverUploadProgress,
  lazyDiscardStagedMedia,
  lazyDownloadMediaItem,
  lazyFileDownload,
  lazyFilePickAndUpload,
  lazySetUploadProgressListener,
  lazyStageMediaPick,
  lazyStartIncomingRingtone,
  lazyStopCallTone,
  lazyUploadStagedMedia,
} from './bridgeHelpers';
import {
  attachSnowfallAndMediaListeners,
  createHostKeyboardAndViewportController,
  detectShadowSnowfallSuppressedSurface,
} from './hostRuntimeHooks';
import {
  isEditableElementFocused,
  normalizeMeasuredKeyboardDp,
  readEffectiveKeyboardMetrics,
  readStoredKeyboardHeightDp,
  syncKeyboardCssAndGlobal,
} from './keyboardMetrics';
import {
  applyCallEndSessionAction,
  applyCallJoinSessionAction,
  applyCallUpdateStateAction,
  applyOverlayBridgeAction,
  applyStorageSetBridgeAction,
  applyThemeBridgeAction,
  clearNativeShellWindowCallbacks,
  computeImeInsetsPayload,
  registerSecondaryNativeCallbacks,
} from './nativeBridgeActions';
import {
  KEYBOARD_METRICS_EVENT_NAME,
  SNOWFALL_EVENT_NAME,
  type ExtendedAndroidBridge,
  type KeyboardMetricsSnapshot,
  type LocaleCode,
  type NativeChatBubbleStatus,
  type ThemeMode,
  type ThemePreference,
  type ThemePresetId,
} from './shellTypes';
import {
  appStorageGet,
  appStorageRemove,
  fallbackStorageSet,
  postCacheClear,
  postCacheGet,
  postCacheRemove,
  postCacheSet,
} from './storageAndCache';
import {
  applyDocumentTheme,
  applySnowfallDomState,
  detectA11yFlags,
  isSafeHttpsUrl,
  normalizeThemeMode,
  normalizeThemePreference,
  normalizeThemePreset,
  parseSnowfallEnabled,
  resolveTheme,
} from './themeSurface';

export interface LynxHostBridgeBaseProps {
  theme: ThemeMode;
  themePreference: ThemePreference;
  themePreset: ThemePresetId;
  systemTheme: ThemeMode;
  locale: LocaleCode;
  safeAreaTop: number;
  safeAreaBottom: number;
  isBubble: boolean;
  snowfallEnabled: boolean;
  keyboardHeightDp: number;
  keyboardVisible: boolean;
}

export interface UseLynxHostBridgeOptions<TProps extends LynxHostBridgeBaseProps> {
  reloadKey: number;
  initialProps: TProps;
  preferElementWidth: boolean;
  applyThemeToDocument: boolean;
  syncGlobalPropsOnSnowfallStorage: boolean;
  allowRelativeSsoUrl?: boolean;
  getBridge: () => ExtendedAndroidBridge | undefined;
  resolveResource: (src: string) => string;
  onCanGoBackChange: (canGoBack: boolean) => void;
  onAppReady?: (
    data: Record<string, unknown> | undefined,
    lynxView: LynxViewElement | null,
  ) => void;
  onSafeAreaUpdated?: (
    safeArea: { safeAreaTop: number; safeAreaBottom: number },
    changed: boolean,
  ) => void;
  handleBubbleBridgeCall: (
    name: string,
    data: Record<string, unknown> | undefined,
    lynxView: LynxViewElement | null,
  ) => unknown;
  handleOpenCallInMainApp: (
    parsed: CallDeepLinkPayload,
    bridge: ExtendedAndroidBridge | undefined,
  ) => { opened: boolean };
  onAfterSsoSession?: (token: string, userId: string) => void;
  onBubbleStatusWindowEvent?: (statusJson: string) => void;
  onActiveBubblesWindowEvent?: (idsJson: string) => void;
}

export function useLynxHostBridge<TProps extends LynxHostBridgeBaseProps>(
  options: UseLynxHostBridgeOptions<TProps>,
) {
  const {
    reloadKey,
    initialProps,
    preferElementWidth,
    applyThemeToDocument,
    syncGlobalPropsOnSnowfallStorage,
    allowRelativeSsoUrl = false,
    getBridge,
    resolveResource,
    onCanGoBackChange,
    onAppReady,
    onSafeAreaUpdated,
    handleBubbleBridgeCall,
    handleOpenCallInMainApp,
    onAfterSsoSession,
    onBubbleStatusWindowEvent,
    onActiveBubblesWindowEvent,
  } = options;

  const lynxViewRef = useRef<LynxViewElement | null>(null);
  const inputCaretControllerRef = useRef<InputCaretController | null>(null);

  const [activeTheme, setActiveTheme] = useState<ThemeMode>(initialProps.theme);
  const [activePreset, setActivePreset] = useState<ThemePresetId>(initialProps.themePreset);
  const [snowfallEnabled, setSnowfallEnabled] = useState<boolean>(initialProps.snowfallEnabled);
  const [explicitChatSurfaceActive, setExplicitChatSurfaceActive] = useState<boolean>(
    initialProps.isBubble,
  );
  const [explicitSurfaceSuppressed, setExplicitSurfaceSuppressed] = useState<boolean>(false);
  const [shadowSuppressedSurfaceActive, setShadowSuppressedSurfaceActive] = useState<boolean>(
    initialProps.isBubble,
  );
  const [safeAreaInsets, setSafeAreaInsets] = useState({
    safeAreaTop: initialProps.safeAreaTop,
    safeAreaBottom: initialProps.safeAreaBottom,
  });
  const [callSession, setCallSession] = useState<CallJoinSessionPayload | null>(null);
  const [callMinimized, setCallMinimized] = useState<boolean>(false);
  const [mediaViewerState, setMediaViewerState] = useState<MediaViewerState | null>(null);
  const [monopolyConfig, setMonopolyConfig] = useState<MonopolyLaunchConfig | null>(null);

  const activeThemeRef = useRef<ThemeMode>(activeTheme);
  activeThemeRef.current = activeTheme;
  const themePreferenceRef = useRef<ThemePreference>(initialProps.themePreference);
  const themePresetRef = useRef<ThemePresetId>(initialProps.themePreset);
  themePresetRef.current = activePreset;
  const systemThemeRef = useRef<ThemeMode>(initialProps.systemTheme);
  const activeLocaleRef = useRef<LocaleCode>(initialProps.locale);
  const snowfallEnabledRef = useRef<boolean>(snowfallEnabled);
  snowfallEnabledRef.current = snowfallEnabled;
  const safeAreaRef = useRef({
    safeAreaTop: initialProps.safeAreaTop,
    safeAreaBottom: initialProps.safeAreaBottom,
  });
  const keyboardMetricsRef = useRef<KeyboardMetricsSnapshot>({
    heightDp: initialProps.keyboardHeightDp,
    liveHeightDp: initialProps.keyboardVisible ? initialProps.keyboardHeightDp : 0,
    visible: initialProps.keyboardVisible,
    animating: false,
    progress: initialProps.keyboardVisible ? 1 : 0,
    measured: initialProps.keyboardHeightDp > 0,
  });
  const imeInsetsRef = useRef({ imeBottom: 0, imeVisible: false });
  const maxViewportHeightRef = useRef<number>(0);
  const lastViewportHeightRef = useRef<number>(0);
  const lastViewportWidthRef = useRef<number>(0);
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
  const explicitSurfaceBridgeSeenRef = useRef<boolean>(false);
  const callSessionRef = useRef<CallJoinSessionPayload | null>(callSession);
  callSessionRef.current = callSession;
  const callMinimizedRef = useRef<boolean>(callMinimized);
  callMinimizedRef.current = callMinimized;
  const mediaViewerStateRef = useRef<MediaViewerState | null>(mediaViewerState);
  mediaViewerStateRef.current = mediaViewerState;
  const monopolyConfigRef = useRef<MonopolyLaunchConfig | null>(monopolyConfig);
  monopolyConfigRef.current = monopolyConfig;
  const monopolyBackHandlerRef = useRef<(() => boolean) | null>(null);

  const syncCanGoBack = useCallback(() => {
    const overlayBlocksBack =
      (Boolean(callSessionRef.current) && !callMinimizedRef.current) ||
      Boolean(mediaViewerStateRef.current) ||
      Boolean(monopolyConfigRef.current);
    onCanGoBackChange(lynxCanGoBackRef.current || overlayBlocksBack);
  }, [onCanGoBackChange]);

  useEffect(() => {
    syncCanGoBack();
  }, [callSession, callMinimized, mediaViewerState, monopolyConfig, syncCanGoBack]);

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
    setExplicitChatSurfaceActive(initialProps.isBubble);
    setExplicitSurfaceSuppressed(false);
    setShadowSuppressedSurfaceActive(initialProps.isBubble);
    explicitSurfaceBridgeSeenRef.current = false;
    applySnowfallDomState(initialProps.snowfallEnabled, initialProps.isBubble);
    if (initialProps.keyboardHeightDp > 0) {
      syncKeyboardCssAndGlobal(
        initialProps.keyboardHeightDp,
        initialProps.keyboardVisible ? initialProps.keyboardHeightDp : 0,
      );
    }
    if (applyThemeToDocument) {
      applyDocumentTheme(initialProps.theme, initialProps.themePreset);
    }
  }, [
    applyThemeToDocument,
    initialProps.isBubble,
    initialProps.keyboardHeightDp,
    initialProps.keyboardVisible,
    initialProps.locale,
    initialProps.safeAreaBottom,
    initialProps.safeAreaTop,
    initialProps.snowfallEnabled,
    initialProps.systemTheme,
    initialProps.theme,
    initialProps.themePreference,
    initialProps.themePreset,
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
      const bridge = getBridge();

      switch (name) {
        case 'storage.get':
        case 'storageGet': {
          const key = typeof data?.key === 'string' ? data.key : '';
          return appStorageGet(bridge, key);
        }
        case 'storage.set':
        case 'storageSet':
          return applyStorageSetBridgeAction({
            bridge,
            data,
            applyThemeToDocument,
            themePreferenceRef,
            themePresetRef,
            systemThemeRef,
            activeLocaleRef,
            setActiveTheme,
            setActivePreset,
            applySnowfallUpdate,
          });
        case 'storage.remove':
        case 'storageRemove': {
          const key = typeof data?.key === 'string' ? data.key : '';
          if (!key) return { ok: false };
          return { ok: appStorageRemove(bridge, key) };
        }
        case 'snowfall.set':
          return { ok: true, enabled: applySnowfallUpdate(data?.enabled) };
        case 'surface.setSnowfallSuppressed': {
          const suppressed = Boolean(data?.suppressed);
          explicitSurfaceBridgeSeenRef.current = true;
          setShadowSuppressedSurfaceActive(false);
          setExplicitSurfaceSuppressed(suppressed);
          return { ok: true, suppressed };
        }
        case 'chat.setSurfaceState': {
          const active = Boolean(data?.inChatThread) || Boolean(data?.trayOpen);
          explicitSurfaceBridgeSeenRef.current = true;
          setShadowSuppressedSurfaceActive(false);
          setExplicitChatSurfaceActive(active);
          inputCaretControllerRef.current?.setSurfaceActive(active);
          if (typeof data?.accountSurfaceActive === 'boolean') {
            setExplicitSurfaceSuppressed(data.accountSurfaceActive);
          }
          return { ok: true };
        }
        case 'keyboard.hide':
          return dispatchKeyboardHide(
            bridge,
            lynxViewRef.current,
            inputCaretControllerRef.current,
            data,
          );
        case 'keyboard.setSlotState': {
          try {
            if (bridge && typeof bridge.setKeyboardSlotState === 'function') {
              bridge.setKeyboardSlotState(JSON.stringify(data ?? {}));
            }
          } catch {
            // Ignore native slot hint errors.
          }
          return { ok: true };
        }
        case 'keyboard.getMetrics': {
          const live = readEffectiveKeyboardMetrics(bridge);
          const bridgeDp =
            bridge && typeof bridge.getKeyboardHeightDp === 'function'
              ? normalizeMeasuredKeyboardDp(bridge.getKeyboardHeightDp())
              : 0;
          const effectiveHeight =
            bridgeDp ||
            live.heightDp ||
            keyboardMetricsRef.current.heightDp ||
            readStoredKeyboardHeightDp();
          const visible = live.visible || imeInsetsRef.current.imeVisible;
          const liveHeightDp = visible
            ? live.liveHeightDp || keyboardMetricsRef.current.liveHeightDp || effectiveHeight
            : 0;
          return {
            heightDp: effectiveHeight,
            liveHeightDp,
            visible,
            animating: keyboardMetricsRef.current.animating,
            progress: keyboardMetricsRef.current.progress,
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
        case 'input.setCaretMode':
          return dispatchInputSetCaretMode(bridge, inputCaretControllerRef.current, data);
        case 'input.syncCaret':
          return dispatchInputSyncCaret(inputCaretControllerRef.current, data);
        case 'input.deleteBackwardGrapheme':
        case 'input.deleteBackward':
          return dispatchInputDeleteBackwardGrapheme(inputCaretControllerRef.current, data);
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
          if (
            url.startsWith('https://') ||
            url.startsWith('http://') ||
            (allowRelativeSsoUrl && url.startsWith('/auth/'))
          ) {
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
          syncCanGoBack();
          return { ok: true };
        case 'theme.set': {
          if (applyThemeToDocument) {
            return applyThemeBridgeAction({
              bridge,
              data,
              themePreferenceRef,
              themePresetRef,
              systemThemeRef,
              activeThemeRef,
              setActivePreset,
              setActiveTheme,
            });
          }
          const rawPref = data?.themePreference;
          if (rawPref === 'system' || rawPref === 'light' || rawPref === 'dark') {
            themePreferenceRef.current = rawPref;
            fallbackStorageSet('theme', rawPref);
          }
          if (typeof data?.themePreset === 'string') {
            const nextPreset = normalizeThemePreset(data.themePreset);
            fallbackStorageSet('themePreset', nextPreset);
            setActivePreset(nextPreset);
          }
          const nextTheme: ThemeMode =
            data?.theme === 'light' || data?.theme === 'dark'
              ? data.theme
              : resolveTheme(themePreferenceRef.current, systemThemeRef.current);
          setActiveTheme(nextTheme);
          return { ok: true };
        }
        case 'chat.getBubbleStatus':
        case 'chat.getActiveBubbleIds':
        case 'chat.syncBubbleMetadata':
        case 'chat.requestNotificationPermission':
        case 'chat.openBubbleSettings':
        case 'chat.setSystemBubbleEnabled':
        case 'chat.showBubble':
        case 'chat.dismissBubble':
        case 'chat.openInMainApp':
        case 'chat.closeBubble':
          return handleBubbleBridgeCall(name, data, lynxViewRef.current);
        case 'app.ready':
          if (!explicitSurfaceBridgeSeenRef.current) {
            const initialSuppressed =
              initialProps.isBubble || detectShadowSnowfallSuppressedSurface(lynxViewRef.current);
            setShadowSuppressedSurfaceActive((prev) =>
              prev === initialSuppressed ? prev : initialSuppressed,
            );
          }
          onAppReady?.(data, lynxViewRef.current);
          return { ok: true };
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
            syncCanGoBack,
          });
        case 'call.endSession':
          return applyCallEndSessionAction({
            bridge,
            data,
            callSessionRef,
            callMinimizedRef,
            setCallSession,
            setCallMinimized,
            syncCanGoBack,
          });
        case 'call.updateState':
          return applyCallUpdateStateAction({
            bridge,
            data,
            callSessionRef,
            callMinimizedRef,
            setCallSession,
            setCallMinimized,
            syncCanGoBack,
          });
        case 'call.openInMainApp': {
          const parsed = parseCallDeepLinkPayload(data);
          if (!parsed) return { opened: false };
          return handleOpenCallInMainApp(parsed, bridge);
        }
        case 'file.pickAndUpload':
          return lazyFilePickAndUpload(bridge, data);
        case 'file.stageMediaPick':
          return lazyStageMediaPick(bridge, data);
        case 'file.uploadStagedMedia':
          return lazyUploadStagedMedia(bridge, data);
        case 'file.cancelUpload':
          return lazyCancelUpload(bridge, data);
        case 'file.discardStagedMedia':
          return lazyDiscardStagedMedia(bridge, data);
        case 'file.download':
          return lazyFileDownload(bridge, data);
        case 'media.openViewer':
        case 'minigame.openMonopoly':
        case 'minigame.closeMonopoly':
          return applyOverlayBridgeAction({
            name,
            data,
            activeLocaleRef,
            activeThemeRef,
            themePresetRef,
            apiBaseUrl:
              typeof (initialProps as { apiBaseUrl?: unknown }).apiBaseUrl === 'string'
                ? ((initialProps as { apiBaseUrl?: string }).apiBaseUrl ?? '')
                : '',
            lynxView: lynxViewRef.current,
            mediaViewerStateRef,
            setMediaViewerState,
            monopolyConfigRef,
            setMonopolyConfig,
            syncCanGoBack,
          });
        default:
          return undefined;
      }
    },
    [
      allowRelativeSsoUrl,
      applySnowfallUpdate,
      applyThemeToDocument,
      getBridge,
      handleBubbleBridgeCall,
      handleOpenCallInMainApp,
      onAppReady,
      syncCanGoBack,
    ],
  );

  useLayoutEffect(() => {
    const el = lynxViewRef.current;
    if (!el) return;

    el.globalProps = { ...initialProps } as unknown as typeof el.globalProps;
    el.onNativeModulesCall = handleNativeModulesCall;
    el.resolveResource = resolveResource;

    const inputCaretController = createInputCaretController({
      getRoot: () => lynxViewRef.current?.shadowRoot ?? document,
      getShadowHost: () => lynxViewRef.current,
      initialActive: initialProps.isBubble,
      onSelectionChanged: (payload) => {
        lynxViewRef.current?.sendGlobalEvent('inputSelectionChanged', [payload]);
      },
      onUserRequestKeyboard: (payload) => {
        lynxViewRef.current?.sendGlobalEvent('composerInputRestoreKeyboard', [payload]);
      },
    });
    inputCaretControllerRef.current = inputCaretController;
    inputCaretController.attach();

    lazySetUploadProgressListener((payload) => {
      lynxViewRef.current?.sendGlobalEvent('uploadProgress', [payload]);
    });

    const dispatchSystemTheme = (resolvedSystemTheme: ThemeMode) => {
      const normalized = normalizeThemeMode(resolvedSystemTheme);
      systemThemeRef.current = normalized;
      if (themePreferenceRef.current === 'system') {
        setActiveTheme(normalized);
        if (applyThemeToDocument) applyDocumentTheme(normalized, themePresetRef.current);
      }
      lynxViewRef.current?.sendGlobalEvent('systemThemeChanged', [{ theme: normalized }]);
    };

    window.__cncAndroidBack = () => {
      if (callSessionRef.current && !callMinimizedRef.current) {
        callMinimizedRef.current = true;
        setCallMinimized(true);
        syncCanGoBack();
        return;
      }
      if (mediaViewerStateRef.current) {
        mediaViewerStateRef.current = null;
        setMediaViewerState(null);
        syncCanGoBack();
        return;
      }
      if (monopolyConfigRef.current) {
        if (!monopolyBackHandlerRef.current?.()) {
          monopolyConfigRef.current = null;
          setMonopolyConfig(null);
          syncCanGoBack();
          lynxViewRef.current?.sendGlobalEvent('minigameClosed', [{}]);
        }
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
    window.__cncStagedMediaResult = (payloadJson: string) => {
      lazyDeliverStagedMediaResult(payloadJson);
    };
    window.__cncUploadProgress = (payloadJson: string) => {
      lazyDeliverUploadProgress(payloadJson);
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
      onSafeAreaUpdated?.({ safeAreaTop, safeAreaBottom }, changed);
    };

    const emitImeInsets = (
      imeBottomRaw: number,
      imeVisibleRaw: boolean,
      syncGlobalProps: boolean,
      liveHeightRaw?: number,
      animatingRaw?: boolean,
      progressRaw?: number,
    ) => {
      const payload = computeImeInsetsPayload({
        el,
        lynxView: lynxViewRef.current,
        imeBottomRaw,
        imeVisibleRaw,
        syncGlobalProps,
        imeInsetsRef,
        lastViewportHeightRef,
        liveHeightRaw,
        animatingRaw,
        progressRaw,
      });
      lynxViewRef.current?.sendGlobalEvent('imeInsetsChanged', [payload]);
    };

    window.__cncImeInsets = (
      imeBottomDp: number,
      imeVisible: boolean,
      liveHeightDp?: number,
      animating?: boolean,
      progress?: number,
    ) => {
      emitImeInsets(imeBottomDp, imeVisible, true, liveHeightDp, animating, progress);
    };

    const viewportCtrl = createHostKeyboardAndViewportController({
      el,
      lynxViewRef,
      keyboardMetricsRef,
      imeInsetsRef,
      maxViewportHeightRef,
      lastViewportHeightRef,
      lastViewportWidthRef,
      preferElementWidth,
      getBridge,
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
      syncGlobalPropsOnStorage: syncGlobalPropsOnSnowfallStorage,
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
      getBridge,
      dispatchSystemTheme,
      emitAppResumed,
    });

    if (onAfterSsoSession) {
      const prevSso = window.__cncSsoSession;
      window.__cncSsoSession = (token: string, userId: string) => {
        onAfterSsoSession(token, userId);
        prevSso?.(token, userId);
      };
    }
    if (onBubbleStatusWindowEvent) {
      window.__cncBubbleStatusChanged = onBubbleStatusWindowEvent;
    }
    if (onActiveBubblesWindowEvent) {
      window.__cncActiveBubblesChanged = onActiveBubblesWindowEvent;
    }

    window.__cncAppResumed = () => {
      const bridge = getBridge();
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

    // Single-shot initial check on mount (no permanent Shadow DOM MutationObserver or 200ms poll).
    // Runtime surface transitions are driven directly by `surface.setSnowfallSuppressed` and
    // `chat.setSurfaceState` bridge calls, eliminating 600+ synchronous MutationObserver callbacks.
    if (!explicitSurfaceBridgeSeenRef.current) {
      const initialSuppressed =
        initialProps.isBubble || detectShadowSnowfallSuppressedSurface(lynxViewRef.current);
      setShadowSuppressedSurfaceActive((prev) =>
        prev === initialSuppressed ? prev : initialSuppressed,
      );
    }

    return () => {
      lazySetUploadProgressListener(null);
      inputCaretController.detach();
      if (inputCaretControllerRef.current === inputCaretController) {
        inputCaretControllerRef.current = null;
      }
      lazyStopCallTone();
      try {
        getBridge()?.setIncomingCallAlert?.(false);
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
  }, [
    applyThemeToDocument,
    getBridge,
    handleNativeModulesCall,
    initialProps,
    onActiveBubblesWindowEvent,
    onAfterSsoSession,
    onBubbleStatusWindowEvent,
    onSafeAreaUpdated,
    preferElementWidth,
    reloadKey,
    resolveResource,
    syncCanGoBack,
    syncGlobalPropsOnSnowfallStorage,
  ]);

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
    syncCanGoBack();
  }, [syncCanGoBack]);
  const handleCloseMediaViewer = useCallback(() => {
    mediaViewerStateRef.current = null;
    setMediaViewerState(null);
    syncCanGoBack();
  }, [syncCanGoBack]);
  const handleCloseMonopoly = useCallback(() => {
    monopolyConfigRef.current = null;
    setMonopolyConfig(null);
    syncCanGoBack();
    lynxViewRef.current?.sendGlobalEvent('minigameClosed', [{}]);
  }, [syncCanGoBack]);
  const handleMonopolyScoreUpdated = useCallback((report: MonopolyScoreReport) => {
    lynxViewRef.current?.sendGlobalEvent('minigameScoreUpdated', [{ ...report }]);
  }, []);
  const handleDownloadMediaItem = useCallback(
    async (item: MediaViewerItem) => lazyDownloadMediaItem(getBridge(), item),
    [getBridge],
  );

  const snowfallSuppressed =
    initialProps.isBubble ||
    explicitChatSurfaceActive ||
    explicitSurfaceSuppressed ||
    shadowSuppressedSurfaceActive ||
    Boolean(monopolyConfig);

  useEffect(() => {
    applySnowfallDomState(snowfallEnabled, snowfallSuppressed);
  }, [snowfallEnabled, snowfallSuppressed]);

  return {
    lynxViewRef,
    activeTheme,
    activePreset,
    snowfallEnabled,
    snowfallEnabledRef,
    snowfallSuppressed,
    safeAreaInsets,
    safeAreaRef,
    setSafeAreaInsets,
    keyboardMetricsRef,
    imeInsetsRef,
    maxViewportHeightRef,
    lastViewportHeightRef,
    lastViewportWidthRef,
    lynxReadyRef,
    callReadyRef,
    pendingOpenConversationRef,
    pendingCloseChatThreadRef,
    pendingCloseChatThreadConvIdRef,
    pendingBubbleStatusRef,
    pendingActiveBubblesRef,
    pendingForegroundStateRef,
    callSession,
    callMinimized,
    setCallMinimized,
    mediaViewerState,
    monopolyConfig,
    monopolyBackHandlerRef,
    handleCallSessionState,
    handleCallActionRequested,
    handleCloseCallOverlay,
    handleCloseMediaViewer,
    handleCloseMonopoly,
    handleMonopolyScoreUpdated,
    handleDownloadMediaItem,
  };
}

export type HostBridgeQueues = {
  pendingOpenConversationRef: MutableRefObject<string | null>;
  pendingCloseChatThreadRef: MutableRefObject<boolean>;
  pendingCloseChatThreadConvIdRef: MutableRefObject<string | null>;
  pendingBubbleStatusRef: MutableRefObject<NativeChatBubbleStatus | null>;
  pendingActiveBubblesRef: MutableRefObject<string[] | null>;
  pendingForegroundStateRef: MutableRefObject<boolean | null>;
};
