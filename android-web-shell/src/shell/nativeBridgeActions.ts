import type { MutableRefObject } from 'react';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import {
  isTerminalCallStatus,
  parseCallJoinSessionPayload,
  type CallJoinSessionPayload,
  type ChatCallDto,
} from '../call/callBridgeTypes';
import {
  parseGunnyLaunchConfig,
  type GunnyLaunchConfig,
} from '../components/gunny/gunnyTypes';
import {
  parseMonopolyLaunchConfig,
  type MonopolyLaunchConfig,
} from '../components/monopoly/monopolyTypes';
import {
  parseMediaViewerRequest,
  type MediaViewerState,
} from '../media/mediaBridgeTypes';
import { parseBubbleStatus, readLiveNativeSafeAreaInsets } from './bootProps';
import { lazyStartIncomingRingtone, lazyStopCallTone } from './bridgeHelpers';
import {
  applyActiveBubblesGlobalUpdate,
  applyBubbleStatusGlobalUpdate,
} from './hostRuntimeHooks';
import {
  measureHostViewportHeight,
  normalizeMeasuredKeyboardDp,
  readEffectiveKeyboardMetrics,
  readStoredKeyboardHeightDp,
} from './keyboardMetrics';
import type {
  ExtendedAndroidBridge,
  KeyboardMetricsSnapshot,
  NativeChatBubbleStatus,
  ThemeMode,
  ThemePreference,
  ThemePresetId,
} from './shellTypes';
import { appStorageSet, fallbackStorageSet } from './storageAndCache';
import {
  applyDocumentTheme,
  isSafeHttpsUrl,
  normalizeLocale,
  normalizeThemePreference,
  normalizeThemePreset,
  resolveTheme,
} from './themeSurface';
import {
  parseKittensOverlayConfig,
  parseUnoOverlayConfig,
  type KittensOverlayConfig,
  type UnoOverlayConfig,
} from './useMinigameOverlayState';

export function applyThemeBridgeAction(params: {
  bridge: ExtendedAndroidBridge | undefined;
  data: Record<string, unknown> | undefined;
  themePreferenceRef: MutableRefObject<ThemePreference>;
  themePresetRef: MutableRefObject<ThemePresetId>;
  systemThemeRef: MutableRefObject<ThemeMode>;
  activeThemeRef?: MutableRefObject<ThemeMode>;
  setActivePreset: (preset: ThemePresetId) => void;
  setActiveTheme: (theme: ThemeMode) => void;
}) {
  const {
    bridge,
    data,
    themePreferenceRef,
    themePresetRef,
    systemThemeRef,
    activeThemeRef,
    setActivePreset,
    setActiveTheme,
  } = params;

  const rawPref = data?.themePreference;
  if (rawPref === 'system' || rawPref === 'light' || rawPref === 'dark') {
    const prefChanged = themePreferenceRef.current !== rawPref;
    themePreferenceRef.current = rawPref;
    if (prefChanged) {
      if (bridge && typeof bridge.setThemePreference === 'function') {
        bridge.setThemePreference(rawPref);
      } else {
        fallbackStorageSet('theme', rawPref);
      }
    }
  }
  if (typeof data?.themePreset === 'string') {
    const nextPreset = normalizeThemePreset(data.themePreset);
    const presetChanged = themePresetRef.current !== nextPreset;
    themePresetRef.current = nextPreset;
    setActivePreset(nextPreset);
    if (presetChanged) {
      if (bridge && typeof bridge.setThemePreset === 'function') {
        bridge.setThemePreset(nextPreset);
      } else {
        fallbackStorageSet('themePreset', nextPreset);
      }
    }
  }
  const nextTheme: ThemeMode =
    data?.theme === 'light' || data?.theme === 'dark'
      ? data.theme
      : resolveTheme(themePreferenceRef.current, systemThemeRef.current);
  const themeChanged = !activeThemeRef || activeThemeRef.current !== nextTheme;
  if (activeThemeRef) {
    activeThemeRef.current = nextTheme;
  }
  setActiveTheme(nextTheme);
  applyDocumentTheme(nextTheme, themePresetRef.current);
  if (themeChanged) {
    if (bridge && typeof bridge.setTheme === 'function') {
      bridge.setTheme(nextTheme);
    } else if (rawPref === undefined && typeof data?.theme === 'string') {
      fallbackStorageSet('theme', normalizeThemePreference(data.theme));
    }
  }
  return { ok: true };
}

export function syncAppReadySafeArea(params: {
  lynxView: LynxViewElement | null;
  data: Record<string, unknown> | undefined;
  safeAreaRef: MutableRefObject<{ safeAreaTop: number; safeAreaBottom: number }>;
  setSafeAreaInsets: (insets: { safeAreaTop: number; safeAreaBottom: number }) => void;
}): boolean {
  const { lynxView, data, safeAreaRef, setSafeAreaInsets } = params;
  // Only poll native insets on app.ready if safe area is still unpopulated (0/0);
  // live updates otherwise arrive via window.__cncSafeAreaInsets and getInitialPropsJson().
  const liveSafeArea =
    safeAreaRef.current.safeAreaTop === 0 && safeAreaRef.current.safeAreaBottom === 0
      ? readLiveNativeSafeAreaInsets()
      : null;
  if (
    liveSafeArea &&
    (liveSafeArea.safeAreaTop !== safeAreaRef.current.safeAreaTop ||
      liveSafeArea.safeAreaBottom !== safeAreaRef.current.safeAreaBottom)
  ) {
    safeAreaRef.current = liveSafeArea;
    setSafeAreaInsets(liveSafeArea);
    if (lynxView) {
      lynxView.globalProps = {
        ...(lynxView.globalProps as Record<string, unknown> | undefined),
        ...liveSafeArea,
      };
    }
  }
  const reportedTop =
    typeof data?.safeAreaTop === 'number' && Number.isFinite(data.safeAreaTop)
      ? Math.round(data.safeAreaTop)
      : null;
  const reportedBottom =
    typeof data?.safeAreaBottom === 'number' && Number.isFinite(data.safeAreaBottom)
      ? Math.round(data.safeAreaBottom)
      : null;
  return (
    reportedTop !== safeAreaRef.current.safeAreaTop ||
    reportedBottom !== safeAreaRef.current.safeAreaBottom
  );
}

export function applyCallJoinSessionAction(params: {
  bridge: ExtendedAndroidBridge | undefined;
  data: Record<string, unknown> | undefined;
  activeThemeRef: MutableRefObject<ThemeMode>;
  themePresetRef: MutableRefObject<ThemePresetId>;
  callSessionRef: MutableRefObject<CallJoinSessionPayload | null>;
  callMinimizedRef: MutableRefObject<boolean>;
  setCallSession: (session: CallJoinSessionPayload | null) => void;
  setCallMinimized: (min: boolean) => void;
  syncCanGoBack: () => void;
}) {
  const parsed = parseCallJoinSessionPayload(params.data);
  if (!parsed) return { ok: false };
  lazyStopCallTone();
  try {
    params.bridge?.setIncomingCallAlert?.(false);
  } catch {
    // Ignore native alert stop errors.
  }
  const enriched: CallJoinSessionPayload = {
    ...parsed,
    theme: parsed.theme ?? params.activeThemeRef.current,
    themePreset: parsed.themePreset ?? params.themePresetRef.current,
  };
  params.callSessionRef.current = enriched;
  params.callMinimizedRef.current = false;
  params.setCallSession(enriched);
  params.setCallMinimized(false);
  params.syncCanGoBack();
  return { ok: true };
}

export function applyCallEndSessionAction(params: {
  bridge: ExtendedAndroidBridge | undefined;
  data: Record<string, unknown> | undefined;
  callSessionRef: MutableRefObject<CallJoinSessionPayload | null>;
  callMinimizedRef: MutableRefObject<boolean>;
  setCallSession: (session: CallJoinSessionPayload | null) => void;
  setCallMinimized: (min: boolean) => void;
  syncCanGoBack: () => void;
}) {
  const targetId = typeof params.data?.callId === 'string' ? params.data.callId.trim() : '';
  lazyStopCallTone();
  try {
    params.bridge?.setIncomingCallAlert?.(false);
  } catch {
    // Ignore native alert stop errors.
  }
  if (!targetId || params.callSessionRef.current?.call.id === targetId) {
    params.callSessionRef.current = null;
    params.callMinimizedRef.current = false;
    params.setCallSession(null);
    params.setCallMinimized(false);
    params.syncCanGoBack();
  }
  return { ok: true };
}

export function applyCallUpdateStateAction(params: {
  bridge: ExtendedAndroidBridge | undefined;
  data: Record<string, unknown> | undefined;
  callSessionRef: MutableRefObject<CallJoinSessionPayload | null>;
  callMinimizedRef: MutableRefObject<boolean>;
  setCallSession: (session: CallJoinSessionPayload | null) => void;
  setCallMinimized: (min: boolean) => void;
  syncCanGoBack: () => void;
}) {
  const incomingCall =
    params.data?.call && typeof params.data.call === 'object'
      ? (params.data.call as ChatCallDto)
      : null;
  if (!incomingCall || typeof incomingCall.id !== 'string' || !incomingCall.id) {
    return { ok: false };
  }
  if (params.callSessionRef.current?.call.id === incomingCall.id) {
    if (isTerminalCallStatus(incomingCall.status)) {
      lazyStopCallTone();
      try {
        params.bridge?.setIncomingCallAlert?.(false);
      } catch {
        // Ignore native alert stop errors.
      }
      params.callSessionRef.current = null;
      params.callMinimizedRef.current = false;
      params.setCallSession(null);
      params.setCallMinimized(false);
      params.syncCanGoBack();
    } else {
      const updated: CallJoinSessionPayload = {
        ...params.callSessionRef.current,
        call: incomingCall,
      };
      params.callSessionRef.current = updated;
      params.setCallSession(updated);
    }
  }
  return { ok: true };
}

export function computeImeInsetsPayload(params: {
  el: LynxViewElement;
  lynxView: LynxViewElement | null;
  imeBottomRaw: number;
  imeVisibleRaw: boolean;
  syncGlobalProps: boolean;
  imeInsetsRef: MutableRefObject<{ imeBottom: number; imeVisible: boolean }>;
  lastViewportHeightRef: MutableRefObject<number>;
  liveHeightRaw?: number;
  animatingRaw?: boolean;
  progressRaw?: number;
}) {
  const imeBottom =
    typeof params.imeBottomRaw === 'number' &&
    Number.isFinite(params.imeBottomRaw) &&
    params.imeBottomRaw >= 0
      ? params.imeBottomRaw
      : 0;
  const imeVisible = Boolean(params.imeVisibleRaw) || imeBottom > 0;
  const liveHeightDp =
    typeof params.liveHeightRaw === 'number' &&
    Number.isFinite(params.liveHeightRaw) &&
    params.liveHeightRaw >= 0
      ? Math.round(params.liveHeightRaw)
      : imeVisible
        ? Math.round(imeBottom)
        : 0;
  const animating = Boolean(params.animatingRaw);
  const progress =
    typeof params.progressRaw === 'number' && Number.isFinite(params.progressRaw)
      ? Math.max(0, Math.min(1, params.progressRaw))
      : imeVisible
        ? 1
        : 0;
  const viewportHeight = measureHostViewportHeight(params.el);
  const previousViewportHeight = params.lastViewportHeightRef.current;
  if (viewportHeight > 0) params.lastViewportHeightRef.current = viewportHeight;
  const shrunk =
    previousViewportHeight > 0 &&
    viewportHeight > 0 &&
    viewportHeight < previousViewportHeight - 1;
  const imeChanged =
    params.imeInsetsRef.current.imeBottom !== imeBottom ||
    params.imeInsetsRef.current.imeVisible !== imeVisible;
  params.imeInsetsRef.current = { imeBottom, imeVisible };
  if (params.lynxView && (params.syncGlobalProps || imeChanged)) {
    params.lynxView.globalProps = {
      ...(params.lynxView.globalProps as Record<string, unknown> | undefined),
      imeBottom,
      imeVisible,
    };
  }
  return {
    imeBottom,
    imeVisible,
    liveHeightDp,
    animating,
    progress,
    viewportHeight,
    previousViewportHeight,
    shrunk,
  };
}

export function registerSecondaryNativeCallbacks(params: {
  lynxViewRef: MutableRefObject<LynxViewElement | null>;
  lynxReadyRef: MutableRefObject<boolean>;
  pendingOpenConversationRef: MutableRefObject<string | null>;
  pendingCloseChatThreadRef: MutableRefObject<boolean>;
  pendingCloseChatThreadConvIdRef: MutableRefObject<string | null>;
  pendingBubbleStatusRef: MutableRefObject<NativeChatBubbleStatus | null>;
  pendingActiveBubblesRef: MutableRefObject<string[] | null>;
  pendingForegroundStateRef: MutableRefObject<boolean | null>;
  getBridge: () => ExtendedAndroidBridge | undefined;
  dispatchSystemTheme: (theme: ThemeMode) => void;
  emitAppResumed: () => void;
}): () => void {
  const {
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
  } = params;

  window.__cncSsoSession = (token: string, userId: string) => {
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
      const activeBubbleIds = parsed.filter(
        (id): id is string => typeof id === 'string' && id.trim().length > 0,
      );
      applyActiveBubblesGlobalUpdate(
        lynxViewRef.current,
        lynxReadyRef.current,
        activeBubbleIds,
        pendingActiveBubblesRef,
      );
    } catch {
      // Ignore invalid bubble id JSON.
    }
  };
  window.__cncBubbleStatusChanged = (statusJson: string) => {
    applyBubbleStatusGlobalUpdate(
      lynxViewRef.current,
      lynxReadyRef.current,
      parseBubbleStatus(statusJson),
      pendingBubbleStatusRef,
    );
  };
  window.__cncSystemThemeChanged = (nextSystemTheme: ThemeMode) => {
    dispatchSystemTheme(nextSystemTheme);
  };

  const syncLiveBubbleStatus = () => {
    const bridge = getBridge();
    try {
      if (bridge?.getBubbleStatus) window.__cncBubbleStatusChanged?.(bridge.getBubbleStatus());
      if (bridge?.getActiveBubbleIds) {
        window.__cncActiveBubblesChanged?.(bridge.getActiveBubbleIds());
      }
    } catch {
      // Ignore transient bridge errors.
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
  const handleResumeSignal = () => {
    syncLiveBubbleStatus();
    emitAppResumed();
  };
  window.__cncAppForegroundChanged = (isForeground: boolean) => {
    const flag = Boolean(isForeground);
    if (flag) syncLiveBubbleStatus();
    emitAppForegroundChanged(flag);
  };
  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      handleResumeSignal();
      emitAppForegroundChanged(true);
    } else {
      emitAppForegroundChanged(false);
    }
  };
  const handlePageHide = () => emitAppForegroundChanged(false);
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('focus', handleResumeSignal);
  window.addEventListener('online', emitAppResumed);
  window.addEventListener('pagehide', handlePageHide);

  return () => {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.removeEventListener('focus', handleResumeSignal);
    window.removeEventListener('online', emitAppResumed);
    window.removeEventListener('pagehide', handlePageHide);
  };
}

export function applyStorageSetBridgeAction(params: {
  bridge: ExtendedAndroidBridge | undefined;
  data: Record<string, unknown> | undefined;
  applyThemeToDocument: boolean;
  themePreferenceRef: MutableRefObject<ThemePreference>;
  themePresetRef: MutableRefObject<ThemePresetId>;
  systemThemeRef: MutableRefObject<ThemeMode>;
  activeLocaleRef: MutableRefObject<'en' | 'vi' | 'ja'>;
  setActiveTheme: (theme: ThemeMode) => void;
  setActivePreset: (preset: ThemePresetId) => void;
  applySnowfallUpdate: (raw: unknown) => boolean;
}): { ok: boolean } {
  const key = typeof params.data?.key === 'string' ? params.data.key : '';
  const value = typeof params.data?.value === 'string' ? params.data.value : String(params.data?.value ?? '');
  if (!key) return { ok: false };
  if (key === 'theme') {
    const pref = normalizeThemePreference(value);
    const changed = params.themePreferenceRef.current !== pref;
    params.themePreferenceRef.current = pref;
    const resolved = resolveTheme(pref, params.systemThemeRef.current);
    params.setActiveTheme(resolved);
    if (params.applyThemeToDocument) applyDocumentTheme(resolved, params.themePresetRef.current);
    if (!changed) return { ok: true };
  } else if (key === 'themePreset') {
    const preset = normalizeThemePreset(value);
    const changed = params.themePresetRef.current !== preset;
    params.themePresetRef.current = preset;
    params.setActivePreset(preset);
    if (params.applyThemeToDocument) {
      applyDocumentTheme(resolveTheme(params.themePreferenceRef.current, params.systemThemeRef.current), preset);
    }
    if (!changed) return { ok: true };
  } else if (key === 'locale') {
    const nextLocale = normalizeLocale(value);
    const changed = params.activeLocaleRef.current !== nextLocale;
    params.activeLocaleRef.current = nextLocale;
    if (!changed) return { ok: true };
  } else if (key === 'snowfallEnabled') {
    params.applySnowfallUpdate(value);
    return { ok: true };
  }
  return { ok: appStorageSet(params.bridge, key, value) };
}

export function applyKeyboardGetMetricsAction(params: {
  bridge: ExtendedAndroidBridge | undefined;
  keyboardMetricsRef: MutableRefObject<KeyboardMetricsSnapshot>;
  imeInsetsRef: MutableRefObject<{ imeBottom: number; imeVisible: boolean }>;
  maxViewportHeightRef: MutableRefObject<number>;
  lastViewportHeightRef: MutableRefObject<number>;
  lastViewportWidthRef: MutableRefObject<number>;
}) {
  const {
    bridge,
    keyboardMetricsRef,
    imeInsetsRef,
    maxViewportHeightRef,
    lastViewportHeightRef,
    lastViewportWidthRef,
  } = params;
  const live = readEffectiveKeyboardMetrics(bridge);
  const bridgeDp =
    bridge && typeof bridge.getKeyboardHeightDp === 'function'
      ? normalizeMeasuredKeyboardDp(bridge.getKeyboardHeightDp())
      : 0;
  const effectiveHeight =
    bridgeDp || live.heightDp || keyboardMetricsRef.current.heightDp || readStoredKeyboardHeightDp();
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

export function applyOpenSsoAction(
  bridge: ExtendedAndroidBridge | undefined,
  data: Record<string, unknown> | undefined,
  allowRelativeSsoUrl: boolean,
) {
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

export function applyOpenBrowserUrlAction(
  bridge: ExtendedAndroidBridge | undefined,
  data: Record<string, unknown> | undefined,
) {
  const url = typeof data?.url === 'string' ? data.url.trim() : '';
  if (!url || !isSafeHttpsUrl(url)) return { opened: false };
  if (bridge && typeof bridge.openExternalUrl === 'function') {
    return { opened: Boolean(bridge.openExternalUrl(url)) };
  }
  window.open(url, '_blank', 'noopener,noreferrer');
  return { opened: true };
}

export function applyFallbackThemeSetAction(params: {
  data: Record<string, unknown> | undefined;
  themePreferenceRef: MutableRefObject<ThemePreference>;
  systemThemeRef: MutableRefObject<ThemeMode>;
  setActivePreset: (preset: ThemePresetId) => void;
  setActiveTheme: (theme: ThemeMode) => void;
}) {
  const { data, themePreferenceRef, systemThemeRef, setActivePreset, setActiveTheme } = params;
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

export function applyCallSetIncomingAlertAction(
  bridge: ExtendedAndroidBridge | undefined,
  data: Record<string, unknown> | undefined,
) {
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

export function applyOverlayBridgeAction(params: {
  name:
    | 'media.openViewer'
    | 'minigame.openMonopoly'
    | 'minigame.closeMonopoly'
    | 'minigame.openGunny'
    | 'minigame.closeGunny'
    | 'minigame.openUno'
    | 'minigame.closeUno'
    | 'minigame.openKittens'
    | 'minigame.closeKittens';
  data: Record<string, unknown> | undefined;
  activeLocaleRef: MutableRefObject<'en' | 'vi' | 'ja'>;
  activeThemeRef: MutableRefObject<ThemeMode>;
  themePresetRef: MutableRefObject<ThemePresetId>;
  apiBaseUrl: string;
  lynxView: LynxViewElement | null;
  mediaViewerStateRef: MutableRefObject<MediaViewerState | null>;
  setMediaViewerState: (state: MediaViewerState | null) => void;
  minigame: {
    monopolyConfigRef: MutableRefObject<MonopolyLaunchConfig | null>;
    setMonopolyConfig: (cfg: MonopolyLaunchConfig | null) => void;
    gunnyConfigRef: MutableRefObject<GunnyLaunchConfig | null>;
    setGunnyConfig: (cfg: GunnyLaunchConfig | null) => void;
    unoConfigRef: MutableRefObject<UnoOverlayConfig | null>;
    setUnoConfig: (cfg: UnoOverlayConfig | null) => void;
    kittensConfigRef: MutableRefObject<KittensOverlayConfig | null>;
    setKittensConfig: (cfg: KittensOverlayConfig | null) => void;
  };
  syncCanGoBack: () => void;
}) {
  const defaults = {
    locale: params.activeLocaleRef.current,
    theme: params.activeThemeRef.current,
    themePreset: params.themePresetRef.current,
    apiBaseUrl: params.apiBaseUrl,
  };
  if (params.name === 'media.openViewer') {
    const parsed = parseMediaViewerRequest(params.data, defaults.locale);
    if (!parsed) return { ok: false, error: 'invalid_media' };
    params.mediaViewerStateRef.current = parsed;
    params.setMediaViewerState(parsed);
    params.syncCanGoBack();
    return { ok: true };
  }
  if (params.name === 'minigame.openMonopoly') {
    const parsed = parseMonopolyLaunchConfig(params.data, defaults);
    params.minigame.monopolyConfigRef.current = parsed;
    params.minigame.setMonopolyConfig(parsed);
    params.syncCanGoBack();
    return { ok: true };
  }
  if (params.name === 'minigame.closeMonopoly') {
    params.minigame.monopolyConfigRef.current = null;
    params.minigame.setMonopolyConfig(null);
    params.syncCanGoBack();
    params.lynxView?.sendGlobalEvent('minigameClosed', [{ game: 'monopoly' }]);
    return { ok: true };
  }
  if (params.name === 'minigame.openGunny') {
    const parsed = parseGunnyLaunchConfig(params.data, defaults);
    params.minigame.gunnyConfigRef.current = parsed;
    params.minigame.setGunnyConfig(parsed);
    params.syncCanGoBack();
    return { ok: true };
  }
  if (params.name === 'minigame.closeGunny') {
    params.minigame.gunnyConfigRef.current = null;
    params.minigame.setGunnyConfig(null);
    params.syncCanGoBack();
    params.lynxView?.sendGlobalEvent('minigameClosed', [{ game: 'gunny' }]);
    return { ok: true };
  }
  if (params.name === 'minigame.openUno') {
    const parsed = parseUnoOverlayConfig(params.data, defaults);
    params.minigame.unoConfigRef.current = parsed;
    params.minigame.setUnoConfig(parsed);
    params.syncCanGoBack();
    return { ok: true };
  }
  if (params.name === 'minigame.closeUno') {
    params.minigame.unoConfigRef.current = null;
    params.minigame.setUnoConfig(null);
    params.syncCanGoBack();
    params.lynxView?.sendGlobalEvent('minigameClosed', [{ game: 'uno' }]);
    return { ok: true };
  }
  if (params.name === 'minigame.openKittens') {
    const parsed = parseKittensOverlayConfig(params.data, defaults);
    params.minigame.kittensConfigRef.current = parsed;
    params.minigame.setKittensConfig(parsed);
    params.syncCanGoBack();
    return { ok: true };
  }
  params.minigame.kittensConfigRef.current = null;
  params.minigame.setKittensConfig(null);
  params.syncCanGoBack();
  params.lynxView?.sendGlobalEvent('minigameClosed', [{ game: 'kittens' }]);
  return { ok: true };
}

export function clearNativeShellWindowCallbacks(): void {
  delete window.__cncAndroidBack;
  delete window.__cncCallPermissionsResult;
  delete window.__cncFileUploadResult;
  delete window.__cncStagedMediaResult;
  delete window.__cncUploadProgress;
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
}
