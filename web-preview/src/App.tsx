import { lazy, Suspense, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CallDeepLinkPayload } from '../../android-web-shell/src/call/callBridgeTypes';
import { parseBubbleStatus } from '../../android-web-shell/src/shell/bootProps';
import {
  applyActiveBubblesGlobalUpdate,
  applyBubbleStatusGlobalUpdate,
} from '../../android-web-shell/src/shell/hostRuntimeHooks';
import type { NativeChatBubbleStatus } from '../../android-web-shell/src/shell/shellTypes';
import { fallbackStorageSet } from '../../android-web-shell/src/shell/storageAndCache';
import { PRESET_CANVAS } from '../../android-web-shell/src/shell/themeSurface';
import { useLynxHostBridge } from '../../android-web-shell/src/shell/useLynxHostBridge';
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
  dismissPreviewBootCurtain,
  readPreviewInitialGlobalProps,
  resolvePreviewResource,
  type BundleStatus,
  type ViewportMode,
} from './preview/previewBoot';
import { PreviewBootCurtain } from './preview/PreviewBootCurtain';
import { PreviewHeader } from './preview/PreviewHeader';
import { usePreviewBoot } from './preview/usePreviewBoot';

const LiveKitCallOverlay = lazy(
  () => import('../../android-web-shell/src/call/LiveKitCallOverlay'),
);
const MediaViewerOverlay = lazy(
  () => import('../../android-web-shell/src/media/MediaViewerOverlay'),
);
const MonopolyGameOverlay = lazy(
  () => import('../../android-web-shell/src/components/monopoly/MonopolyGameOverlay'),
);
const GunnyGameOverlay = lazy(
  () =>
    import(
      /* webpackChunkName: "gunny-game" */ '../../android-web-shell/src/components/gunny/GunnyGameOverlay'
    ),
);
const UnoGameOverlay = lazy(
  () =>
    import(
      /* webpackChunkName: "uno-game" */ '../../android-web-shell/src/components/uno/UnoGameOverlay'
    ),
);
const KittensGameOverlay = lazy(
  () =>
    import(
      /* webpackChunkName: "kittens-game" */ '../../android-web-shell/src/components/kittens/KittensGameOverlay'
    ),
);
const WinterSnowfallOverlay = lazy(
  () => import('../../android-web-shell/src/winter/WinterSnowfallOverlay'),
);

const NO_NATIVE_BRIDGE = () => undefined;

export function App() {
  const [mode, setMode] = useState<ViewportMode>('mobile');
  const [status, setStatus] = useState<BundleStatus>('loading');
  const [statusDetail, setStatusDetail] = useState<string>('Mounting main.web.bundle...');
  const [reloadKey, setReloadKey] = useState<number>(0);
  const [canGoBack, setCanGoBack] = useState<boolean>(false);
  const [viewportReady, setViewportReady] = useState<boolean>(false);
  const [curtainMounted, setCurtainMounted] = useState<boolean>(true);

  const btsReadyRef = useRef<boolean>(false);
  const checkReadyRef = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    dismissPreviewBootCurtain();
  }, []);

  const bootConfig = useMemo(() => readPreviewInitialGlobalProps(), [reloadKey]);
  const initialProps = bootConfig.props;

  const isBubbleRef = useRef<boolean>(initialProps.isBubble);
  isBubbleRef.current = initialProps.isBubble;
  const mockBubbleStatusRef = useRef<NativeChatBubbleStatus>(bootConfig.initialBubbleStatus);
  const mockSystemEnabledRef = useRef<boolean>(initialProps.systemBubbleEnabled);
  const mockAndroidBubbleEnabledRef = useRef<boolean>(bootConfig.mockAndroidBubble !== 'none');
  const mockActiveBubbleIdsRef = useRef<string[]>([]);

  useLayoutEffect(() => {
    mockBubbleStatusRef.current = { ...bootConfig.initialBubbleStatus };
    mockSystemEnabledRef.current = initialProps.systemBubbleEnabled;
    mockAndroidBubbleEnabledRef.current = bootConfig.mockAndroidBubble !== 'none';
  }, [bootConfig.initialBubbleStatus, bootConfig.mockAndroidBubble, initialProps.systemBubbleEnabled]);

  const mockBubbleRefs = useMemo(
    () => ({
      enabledRef: mockAndroidBubbleEnabledRef,
      statusRef: mockBubbleStatusRef,
      systemEnabledRef: mockSystemEnabledRef,
      activeIdsRef: mockActiveBubbleIdsRef,
    }),
    [],
  );

  const handleBubbleBridgeCall = useCallback(
    (name: string, data: Record<string, unknown> | undefined) => {
      switch (name) {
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
        default:
          return undefined;
      }
    },
    [mockBubbleRefs],
  );

  const handleOpenCallInMainApp = useCallback((_parsed: CallDeepLinkPayload) => {
    return { opened: mockAndroidBubbleEnabledRef.current || isBubbleRef.current };
  }, []);

  const handleAfterSsoSession = useCallback((token: string, userId: string) => {
    fallbackStorageSet('token', token);
    if (userId) fallbackStorageSet('userId', userId);
  }, []);

  const hostRef = useRef<ReturnType<typeof useLynxHostBridge> | null>(null);

  const handleBubbleStatusWindowEvent = useCallback((statusJson: string) => {
    const parsedStatus = parseBubbleStatus(statusJson);
    mockBubbleStatusRef.current = parsedStatus;
    const h = hostRef.current;
    if (!h) return;
    applyBubbleStatusGlobalUpdate(
      h.lynxViewRef.current,
      h.lynxReadyRef.current,
      parsedStatus,
      h.pendingBubbleStatusRef,
    );
  }, []);

  const handleActiveBubblesWindowEvent = useCallback((idsJson: string) => {
    try {
      const parsed = JSON.parse(idsJson);
      if (!Array.isArray(parsed)) return;
      mockActiveBubbleIdsRef.current = parsed
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        .slice(-3);
      const h = hostRef.current;
      if (!h) return;
      applyActiveBubblesGlobalUpdate(
        h.lynxViewRef.current,
        h.lynxReadyRef.current,
        mockActiveBubbleIdsRef.current,
        h.pendingActiveBubblesRef,
      );
    } catch {
      // Ignore invalid bubble id JSON.
    }
  }, []);

  const handleAppReady = useCallback(() => {
    btsReadyRef.current = true;
    checkReadyRef.current?.();
  }, []);

  const handleReload = useCallback(() => {
    btsReadyRef.current = false;
    setViewportReady(false);
    setCurtainMounted(true);
    setStatus('loading');
    setStatusDetail('Reloading /main.web.bundle...');
    setReloadKey((k) => k + 1);
  }, []);

  const host = useLynxHostBridge({
    reloadKey,
    initialProps,
    preferElementWidth: true,
    applyThemeToDocument: true,
    syncGlobalPropsOnSnowfallStorage: false,
    allowRelativeSsoUrl: true,
    getBridge: NO_NATIVE_BRIDGE,
    resolveResource: resolvePreviewResource,
    onCanGoBackChange: setCanGoBack,
    onAppReady: handleAppReady,
    handleBubbleBridgeCall,
    handleOpenCallInMainApp,
    onAfterSsoSession: handleAfterSsoSession,
    onBubbleStatusWindowEvent: handleBubbleStatusWindowEvent,
    onActiveBubblesWindowEvent: handleActiveBubblesWindowEvent,
  });
  hostRef.current = host;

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

  usePreviewBoot({
    reloadKey,
    lynxViewRef: host.lynxViewRef,
    lynxReadyRef: host.lynxReadyRef,
    btsReadyRef,
    callReadyRef: host.callReadyRef,
    checkReadyRef,
    keyboardMetricsRef: host.keyboardMetricsRef,
    maxViewportHeightRef: host.maxViewportHeightRef,
    lastViewportHeightRef: host.lastViewportHeightRef,
    lastViewportWidthRef: host.lastViewportWidthRef,
    queues: bootQueues,
    setStatus,
    setStatusDetail,
    setViewportReady,
    setCurtainMounted,
  });

  const activeCanvas = PRESET_CANVAS[host.activePreset] ?? PRESET_CANVAS['apple-glass'];
  const activeSurfaceStyle = {
    backgroundColor: host.activeTheme === 'light' ? activeCanvas.light : activeCanvas.dark,
    color: host.activeTheme === 'light' ? activeCanvas.fgLight : activeCanvas.fgDark,
  };
  const shouldMountSnowfall =
    host.snowfallEnabled && viewportReady && isWinterSnowSeason() && !host.snowfallSuppressed;

  return (
    <div className={`preview-root preview-root--${host.activeTheme}`} style={activeSurfaceStyle}>
      <PreviewHeader
        status={status}
        statusDetail={statusDetail}
        canGoBack={canGoBack}
        mode={mode}
        onSimulateBack={() => window.__cncAndroidBack?.()}
        onReload={handleReload}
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
              ...activeSurfaceStyle,
            }}
          >
            <lynx-view
              key={reloadKey}
              ref={host.lynxViewRef}
              url={BUNDLE_PATH}
              transform-vh=""
              transform-vw=""
              style={{
                position: 'relative',
                zIndex: 1,
                width: '100%',
                minWidth: '100%',
                height: '100%',
                display: 'flex',
              }}
            />

            <PreviewBootCurtain
              status={status}
              curtainMounted={curtainMounted}
              viewportReady={viewportReady}
              activeTheme={host.activeTheme}
              surfaceStyle={activeSurfaceStyle}
              statusDetail={statusDetail}
              onReload={handleReload}
            />

            {shouldMountSnowfall && (
              <Suspense fallback={null}>
                <WinterSnowfallOverlay
                  enabled={host.snowfallEnabled}
                  theme={host.activeTheme}
                  containerMode="contained"
                  suppressed={host.snowfallSuppressed}
                />
              </Suspense>
            )}

            {host.mediaViewerState && (
              <Suspense fallback={null}>
                <MediaViewerOverlay
                  state={host.mediaViewerState}
                  onClose={host.handleCloseMediaViewer}
                  onDownload={host.handleDownloadMediaItem}
                  containerMode="contained"
                />
              </Suspense>
            )}

            {host.monopolyConfig && (
              <Suspense fallback={null}>
                <MonopolyGameOverlay
                  config={host.monopolyConfig}
                  containerMode="contained"
                  backHandlerRef={host.monopolyBackHandlerRef}
                  onScoreUpdated={host.handleMonopolyScoreUpdated}
                  onClose={host.handleCloseMonopoly}
                />
              </Suspense>
            )}

            {host.gunnyConfig && (
              <Suspense fallback={null}>
                <GunnyGameOverlay
                  config={host.gunnyConfig}
                  containerMode="contained"
                  backHandlerRef={host.gunnyBackHandlerRef}
                  onScoreUpdated={host.handleGunnyScoreUpdated}
                  onClose={host.handleCloseGunny}
                />
              </Suspense>
            )}

            {host.unoConfig && (
              <Suspense fallback={null}>
                <UnoGameOverlay
                  config={host.unoConfig}
                  containerMode="contained"
                  backHandlerRef={host.unoBackHandlerRef}
                  onScoreUpdated={host.handleUnoScoreUpdated}
                  onClose={host.handleCloseUno}
                />
              </Suspense>
            )}

            {host.kittensConfig && (
              <Suspense fallback={null}>
                <KittensGameOverlay
                  config={host.kittensConfig}
                  containerMode="contained"
                  backHandlerRef={host.kittensBackHandlerRef}
                  onScoreUpdated={host.handleKittensScoreUpdated}
                  onClose={host.handleCloseKittens}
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
