import { lazy, Suspense, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import type { CallDeepLinkPayload } from './call/callBridgeTypes';
import {
  dismissBootSplashElement,
  getAndroidBridge,
  parseBubbleStatus,
  readInitialGlobalProps,
  resolveMobileResource,
} from './shell/bootProps';
import {
  buildShowChatBubblePayload,
  buildSyncBubbleMetadataPayload,
  readBubbleStatusAfterSystemToggle,
} from './shell/bridgeHelpers';
import { useWinterSeasonSync } from './shell/hostRuntimeHooks';
import { syncAppReadySafeArea } from './shell/nativeBridgeActions';
import { installPictureInPictureBridge, usePictureInPicture } from './shell/pictureInPicture';
import { ShellSplashAndErrorOverlays } from './shell/ShellOverlays';
import {
  BUNDLE_URL,
  DEFAULT_BUBBLE_STATUS,
  type ExtendedAndroidBridge,
  type NativeChatBubbleStatus,
  type ShellState,
} from './shell/shellTypes';
import { PRESET_CANVAS } from './shell/themeSurface';
import { useAndroidBootLifecycle } from './shell/useAndroidBootLifecycle';
import { useLynxHostBridge } from './shell/useLynxHostBridge';
import { isNewYearOverlayCandidate } from './newYear/newYearCelebration';
import {
  clearAppUpdateNotice,
  installAppUpdateBridge,
  useAppUpdateNotice,
} from './update/appUpdateNotice';
import { isWinterSnowSeason } from './winter/winterSeason';

installPictureInPictureBridge();
installAppUpdateBridge();

const AppUpdateOverlay = lazy(() => import('./update/AppUpdateOverlay'));
const LiveKitCallOverlay = lazy(() => import('./call/LiveKitCallOverlay'));
const MediaViewerOverlay = lazy(() => import('./media/MediaViewerOverlay'));
const NewYearCelebrationOverlay = lazy(() => import('./newYear/NewYearCelebrationOverlay'));
const WinterSnowfallOverlay = lazy(() => import('./winter/WinterSnowfallOverlay'));

export function App() {
  const [reloadKey, setReloadKey] = useState<number>(0);
  const [shellState, setShellState] = useState<ShellState>('loading');
  const [overlayMounted, setOverlayMounted] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [inWinterSeason, setInWinterSeason] = useState<boolean>(() => isWinterSnowSeason());
  const [newYearDone, setNewYearDone] = useState<boolean>(false);

  const btsReadyRef = useRef<boolean>(false);
  const checkReadyRef = useRef<(() => void) | null>(null);
  const onSafeAreaUpdatedDuringBootRef = useRef<(() => void) | null>(null);
  const nativeReadyNotifiedRef = useRef<boolean>(false);
  const lastCanGoBackSentRef = useRef<boolean>(false);

  const initialProps = useMemo(() => readInitialGlobalProps(), [reloadKey]);
  void initialProps.initialPostListCache;

  const cachedBubbleStatusRef = useRef<NativeChatBubbleStatus>({
    bubblesSupported: initialProps.bubblesSupported,
    notificationsEnabled: initialProps.notificationsEnabled,
    bubblesAllowed: initialProps.bubblesAllowed,
    bubblePreference: initialProps.bubblePreference,
    globalBubblesEnabled: initialProps.globalBubblesEnabled,
    permissionGranted: initialProps.permissionGranted,
    serviceRunning: initialProps.serviceRunning,
  });
  const cachedActiveBubbleIdsRef = useRef<string[]>(
    (() => {
      try {
        const parsed = initialProps.activeBubbleIds ? JSON.parse(initialProps.activeBubbleIds) : [];
        return Array.isArray(parsed)
          ? parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          : [];
      } catch {
        return [];
      }
    })(),
  );
  const bubbleStatusCacheFreshRef = useRef<boolean>(true);
  const activeBubbleIdsCacheFreshRef = useRef<boolean>(true);

  useLayoutEffect(() => {
    cachedBubbleStatusRef.current = {
      bubblesSupported: initialProps.bubblesSupported,
      notificationsEnabled: initialProps.notificationsEnabled,
      bubblesAllowed: initialProps.bubblesAllowed,
      bubblePreference: initialProps.bubblePreference,
      globalBubblesEnabled: initialProps.globalBubblesEnabled,
      permissionGranted: initialProps.permissionGranted,
      serviceRunning: initialProps.serviceRunning,
    };
    try {
      const parsed = initialProps.activeBubbleIds ? JSON.parse(initialProps.activeBubbleIds) : [];
      cachedActiveBubbleIdsRef.current = Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        : [];
    } catch {
      cachedActiveBubbleIdsRef.current = [];
    }
    bubbleStatusCacheFreshRef.current = true;
    activeBubbleIdsCacheFreshRef.current = true;
    lastCanGoBackSentRef.current = false;
  }, [initialProps]);

  const handleCanGoBackChange = useCallback((canGoBack: boolean) => {
    if (lastCanGoBackSentRef.current === canGoBack) return;
    lastCanGoBackSentRef.current = canGoBack;
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.setCanGoBack === 'function') {
      bridge.setCanGoBack(canGoBack);
    }
  }, []);

  const handleBubbleBridgeCall = useCallback(
    (
      name: string,
      data: Record<string, unknown> | undefined,
      lynxView: LynxViewElement | null,
    ) => {
      const bridge = getAndroidBridge();
      switch (name) {
        case 'chat.getBubbleStatus':
          if (bubbleStatusCacheFreshRef.current) {
            bubbleStatusCacheFreshRef.current = false;
            return { ...cachedBubbleStatusRef.current };
          }
          if (bridge && typeof bridge.getBubbleStatus === 'function') {
            try {
              const parsed = parseBubbleStatus(bridge.getBubbleStatus());
              cachedBubbleStatusRef.current = parsed;
              return parsed;
            } catch {
              return { ...DEFAULT_BUBBLE_STATUS };
            }
          }
          return { ...DEFAULT_BUBBLE_STATUS };
        case 'chat.getActiveBubbleIds':
          if (activeBubbleIdsCacheFreshRef.current) {
            activeBubbleIdsCacheFreshRef.current = false;
            return { activeBubbleIds: [...cachedActiveBubbleIdsRef.current] };
          }
          if (bridge && typeof bridge.getActiveBubbleIds === 'function') {
            try {
              const parsed = JSON.parse(bridge.getActiveBubbleIds());
              if (Array.isArray(parsed)) {
                const ids = parsed.filter(
                  (id): id is string => typeof id === 'string' && id.trim().length > 0,
                );
                cachedActiveBubbleIdsRef.current = ids;
                return { activeBubbleIds: ids };
              }
            } catch {
              return { activeBubbleIds: [] };
            }
          }
          return { activeBubbleIds: [] };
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
          bubbleStatusCacheFreshRef.current = false;
          const enabled = Boolean(data?.enabled);
          if (lynxView) {
            lynxView.globalProps = {
              ...(lynxView.globalProps as Record<string, unknown> | undefined),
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
        default:
          return undefined;
      }
    },
    [],
  );

  const handleOpenCallInMainApp = useCallback(
    (parsed: CallDeepLinkPayload, bridge: ExtendedAndroidBridge | undefined) => {
      if (!bridge || typeof bridge.openCallInMainApp !== 'function') {
        return { opened: false };
      }
      return { opened: Boolean(bridge.openCallInMainApp(JSON.stringify(parsed))) };
    },
    [],
  );

  const resolveResource = useCallback(
    (src: string) => resolveMobileResource(src, initialProps.apiBaseUrl),
    [initialProps.apiBaseUrl],
  );

  const hostSafeAreaRef = useRef<{ safeAreaTop: number; safeAreaBottom: number }>({
    safeAreaTop: initialProps.safeAreaTop,
    safeAreaBottom: initialProps.safeAreaBottom,
  });
  const setHostSafeAreaRef = useRef<
    ((insets: { safeAreaTop: number; safeAreaBottom: number }) => void) | null
  >(null);

  const handleAppReady = useCallback(
    (data: Record<string, unknown> | undefined, lynxView: LynxViewElement | null) => {
      btsReadyRef.current = true;
      const needsEmit = syncAppReadySafeArea({
        lynxView,
        data,
        safeAreaRef: hostSafeAreaRef,
        setSafeAreaInsets: (next) => setHostSafeAreaRef.current?.(next),
      });
      if (needsEmit) {
        lynxView?.sendGlobalEvent('safeAreaInsetsChanged', [hostSafeAreaRef.current]);
      }
      checkReadyRef.current?.();
    },
    [],
  );

  const handleSafeAreaUpdated = useCallback(
    (next: { safeAreaTop: number; safeAreaBottom: number }, changed: boolean) => {
      hostSafeAreaRef.current = next;
      if (changed) onSafeAreaUpdatedDuringBootRef.current?.();
    },
    [],
  );

  const host = useLynxHostBridge({
    reloadKey,
    initialProps,
    preferElementWidth: false,
    applyThemeToDocument: true,
    syncGlobalPropsOnSnowfallStorage: true,
    getBridge: getAndroidBridge,
    resolveResource,
    onCanGoBackChange: handleCanGoBackChange,
    onAppReady: handleAppReady,
    onSafeAreaUpdated: handleSafeAreaUpdated,
    handleBubbleBridgeCall,
    handleOpenCallInMainApp,
  });

  hostSafeAreaRef.current = host.safeAreaRef.current;
  setHostSafeAreaRef.current = host.setSafeAreaInsets;

  useWinterSeasonSync(host.snowfallEnabledRef, setInWinterSeason);

  const bootQueues = useMemo(
    () => ({
      pendingOpenConversationRef: host.pendingOpenConversationRef,
      pendingCloseChatThreadRef: host.pendingCloseChatThreadRef,
      pendingCloseChatThreadConvIdRef: host.pendingCloseChatThreadConvIdRef,
      pendingBubbleStatusRef: host.pendingBubbleStatusRef,
      pendingActiveBubblesRef: host.pendingActiveBubblesRef,
      pendingForegroundStateRef: host.pendingForegroundStateRef,
    }),
    [
      host.pendingActiveBubblesRef,
      host.pendingBubbleStatusRef,
      host.pendingCloseChatThreadConvIdRef,
      host.pendingCloseChatThreadRef,
      host.pendingForegroundStateRef,
      host.pendingOpenConversationRef,
    ],
  );

  const hasShadowCompiledStyles = useCallback((sr: ShadowRoot): boolean => {
    return (
      (Array.isArray(sr.adoptedStyleSheets) && sr.adoptedStyleSheets.length > 0) ||
      Array.from(sr.querySelectorAll('style')).some(
        (styleEl) => (styleEl.textContent?.length ?? 0) > 100,
      )
    );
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

  const handleReload = useCallback(() => {
    nativeReadyNotifiedRef.current = false;
    setErrorMessage('');
    setShellState('loading');
    setOverlayMounted(true);
    setNewYearDone(false);
    setReloadKey((prev) => prev + 1);
  }, []);

  useLayoutEffect(() => {
    if (shellState === 'error') {
      dismissBootSplashElement(true);
      notifyNativeHostReady();
    }
  }, [notifyNativeHostReady, shellState]);

  useAndroidBootLifecycle({
    reloadKey,
    nativeSplash: Boolean(initialProps.nativeSplash),
    lynxViewRef: host.lynxViewRef,
    lynxReadyRef: host.lynxReadyRef,
    btsReadyRef,
    callReadyRef: host.callReadyRef,
    checkReadyRef,
    onSafeAreaUpdatedDuringBootRef,
    safeAreaRef: host.safeAreaRef,
    keyboardMetricsRef: host.keyboardMetricsRef,
    imeInsetsRef: host.imeInsetsRef,
    maxViewportHeightRef: host.maxViewportHeightRef,
    lastViewportHeightRef: host.lastViewportHeightRef,
    lastViewportWidthRef: host.lastViewportWidthRef,
    queues: bootQueues,
    setSafeAreaInsets: host.setSafeAreaInsets,
    setShellState,
    setOverlayMounted,
    setErrorMessage,
    hasShadowCompiledStyles,
    notifyNativeHostReady,
  });

  const activeCanvas = PRESET_CANVAS[host.activePreset] ?? PRESET_CANVAS['apple-glass'];
  const activeSurfaceStyle = {
    backgroundColor: host.activeTheme === 'light' ? activeCanvas.light : activeCanvas.dark,
    color: host.activeTheme === 'light' ? activeCanvas.fgLight : activeCanvas.fgDark,
  };
  const shouldMountSnowfall =
    host.snowfallEnabled && shellState === 'ready' && inWinterSeason && !host.snowfallSuppressed;
  const newYearCandidate = useMemo(() => isNewYearOverlayCandidate(), [reloadKey]);
  const shouldMountNewYear =
    !initialProps.isBubble && shellState === 'ready' && !newYearDone && newYearCandidate;
  const handleNewYearDismiss = useCallback(() => setNewYearDone(true), []);

  const pictureInPicture = usePictureInPicture();
  const floating = pictureInPicture.active;
  const updateNotice = useAppUpdateNotice();
  // An automatic notice waits until nothing else needs attention: not over a call, a photo, the
  // new year greeting, or while reading and typing in chat.
  const shouldShowUpdate =
    updateNotice !== null &&
    shellState === 'ready' &&
    !initialProps.isBubble &&
    !floating &&
    !host.callSession &&
    !host.mediaViewerState &&
    !shouldMountNewYear &&
    (updateNotice.manual || !host.snowfallSuppressed);
  const handleStartUpdate = useCallback(() => {
    getAndroidBridge()?.startAppUpdate?.();
  }, []);
  const handleSnoozeUpdate = useCallback(() => {
    getAndroidBridge()?.snoozeAppUpdate?.();
    clearAppUpdateNotice();
  }, []);

  return (
    <div
      className={
        host.activeTheme === 'light' ? 'shell-root shell-root--light' : 'shell-root shell-root--dark'
      }
      style={activeSurfaceStyle}
    >
      <lynx-view
        key={reloadKey}
        ref={host.lynxViewRef}
        url={BUNDLE_URL}
        transform-vw=""
        transform-vh=""
        style={{
          position: 'relative',
          zIndex: 1,
          width: '100%',
          minWidth: '100%',
          height: '100%',
          display: 'flex',
          // Behind the floating call window the app keeps its full-screen size, so returning to
          // it shows the same scroll position instead of a screen squeezed to thumbnail width.
          ...(floating && pictureInPicture.fullWidth > 0
            ? {
                width: `${pictureInPicture.fullWidth}px`,
                minWidth: `${pictureInPicture.fullWidth}px`,
                height: `${pictureInPicture.fullHeight}px`,
                visibility: 'hidden' as const,
              }
            : {}),
        }}
      />

      {shouldMountSnowfall && (
        <Suspense fallback={null}>
          <WinterSnowfallOverlay
            enabled={host.snowfallEnabled && shellState === 'ready'}
            theme={host.activeTheme}
            containerMode="viewport"
            suppressed={host.snowfallSuppressed}
          />
        </Suspense>
      )}

      <ShellSplashAndErrorOverlays
        shellState={shellState}
        overlayMounted={overlayMounted}
        activeTheme={host.activeTheme}
        activeSurfaceStyle={activeSurfaceStyle}
        errorMessage={errorMessage}
        onReload={handleReload}
      />

      {host.mediaViewerState && (
        <Suspense fallback={null}>
          <MediaViewerOverlay
            state={host.mediaViewerState}
            onClose={host.handleCloseMediaViewer}
            onDownload={host.handleDownloadMediaItem}
            containerMode="viewport"
            safeAreaTop={host.safeAreaInsets.safeAreaTop}
            safeAreaBottom={host.safeAreaInsets.safeAreaBottom}
          />
        </Suspense>
      )}

      {host.callSession && (
        <Suspense fallback={null}>
          <LiveKitCallOverlay
            session={host.callSession}
            minimized={host.callMinimized}
            onMinimizedChange={host.setCallMinimized}
            onSessionState={host.handleCallSessionState}
            onActionRequested={host.handleCallActionRequested}
            onCloseOverlay={host.handleCloseCallOverlay}
            getAndroidBridge={getAndroidBridge}
            containerMode="viewport"
            safeAreaTop={host.safeAreaInsets.safeAreaTop}
            safeAreaBottom={host.safeAreaInsets.safeAreaBottom}
            floating={floating}
          />
        </Suspense>
      )}

      {shouldShowUpdate && (
        <Suspense fallback={null}>
          <AppUpdateOverlay
            notice={updateNotice}
            locale={host.activeLocale}
            theme={host.activeTheme}
            safeAreaBottom={host.safeAreaInsets.safeAreaBottom}
            onUpdate={handleStartUpdate}
            onLater={handleSnoozeUpdate}
            onClose={clearAppUpdateNotice}
          />
        </Suspense>
      )}

      {shouldMountNewYear && (
        <Suspense fallback={null}>
          <NewYearCelebrationOverlay
            locale={host.activeLocale}
            theme={host.activeTheme}
            containerMode="viewport"
            safeAreaTop={host.safeAreaInsets.safeAreaTop}
            safeAreaBottom={host.safeAreaInsets.safeAreaBottom}
            getAndroidBridge={getAndroidBridge}
            onDismiss={handleNewYearDismiss}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
